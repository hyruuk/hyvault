"""Read-only access to the local Zotero database, through a copy in .cache/ (the live file is never opened)."""

from __future__ import annotations

import os
import re
import shutil
import sqlite3
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import quote

from .core import VaultError

SKIP_TYPES = ("attachment", "note", "annotation")
FIELDS = ("title", "date", "DOI", "url", "abstractNote", "extra", "citationKey", "publicationTitle",
          "proceedingsTitle", "bookTitle", "websiteTitle", "repository", "university", "publisher")
VENUE_FIELDS = ("publicationTitle", "proceedingsTitle", "bookTitle", "websiteTitle", "repository", "university",
                "publisher")
TITLE_SKIP = set("""a an the of on in at to for and or with from by is are do does how what why when
le la les l un une des du de d et ou en au aux sur pour par dans""".split())


def default_db() -> Path:
    return Path(os.environ.get("ZOTERO_DB") or Path.home() / "Zotero" / "zotero.sqlite").expanduser()


def snapshot(root: Path, source: Path | None = None) -> Path | None:
    """Copy the Zotero database to .cache/zotero.sqlite (when the live one changed). None if there is none."""
    source = source or default_db()
    if not source.is_file():
        return None
    target = root / ".cache" / "zotero.sqlite"
    stat = source.stat()
    if target.is_file() and target.stat().st_mtime >= stat.st_mtime and target.stat().st_size == stat.st_size:
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(".sqlite.tmp")
    shutil.copy2(source, tmp)
    tmp.replace(target)
    return target


def connect(path: Path) -> sqlite3.Connection:
    """Open a database file read-only (immutable: no locks, no journal)."""
    return sqlite3.connect(f"file:{quote(str(path))}?mode=ro&immutable=1", uri=True)


def ascii_lower(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return text.lower()


def normalise_doi(value: str | None) -> str | None:
    if not value:
        return None
    m = re.search(r"10\.\d{4,9}/\S+", value.strip())
    return m[0].rstrip(".,;").lower() if m else None


def normalise_title(value: str | None) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", ascii_lower(value or "")))


def citekey(last_name: str, year: str | None, title: str) -> str:
    """`<firstauthorlastname><year><firstsignificanttitleword>`, lowercase ASCII."""
    last = re.sub(r"[^a-z0-9]", "", ascii_lower(last_name or ""))
    word = next((w for w in re.findall(r"[a-z0-9]+", ascii_lower(title or "")) if w not in TITLE_SKIP), "")
    return f"{last}{year or ''}{word}"


@dataclass
class Ref:
    """A bibliographic record, from Zotero or OpenAlex."""
    title: str
    authors: list[tuple[str, str]] = field(default_factory=list)  # (first, last)
    year: str | None = None
    venue: str | None = None
    doi: str | None = None
    url: str | None = None
    abstract: str | None = None
    tags: list[str] = field(default_factory=list)
    item_type: str | None = None
    zotero_key: str | None = None
    zotero_link: str | None = None
    stored_citekey: str | None = None

    @property
    def citekey(self) -> str:
        if self.stored_citekey:
            return self.stored_citekey
        last = self.authors[0][1] if self.authors else ""
        return citekey(last, self.year, self.title)

    def author_names(self) -> list[str]:
        return [" ".join(p for p in (first, last) if p) for first, last in self.authors]


def _year(date: str | None) -> str | None:
    m = re.search(r"\b(1[5-9]\d\d|2\d\d\d)\b", date or "")
    return m[1] if m else None


def _stored_citekey(fields: dict) -> str | None:
    if fields.get("citationKey"):
        return fields["citationKey"].strip()
    m = re.search(r"^Citation Key:\s*(\S+)", fields.get("extra") or "", re.M)
    return m[1] if m else None


def load(db: Path) -> list[Ref]:
    """Every regular item (no attachments, notes, annotations or trashed items) of every library."""
    try:
        conn = connect(db)
        return _load(conn)
    except sqlite3.Error as e:
        raise VaultError(f"cannot read the Zotero database copy {db}: {e}") from None


def _load(conn: sqlite3.Connection) -> list[Ref]:
    marks = ",".join("?" * len(SKIP_TYPES))
    rows = conn.execute(
        f"""SELECT i.itemID, i.key, t.typeName, l.type, g.groupID
            FROM items i
            JOIN itemTypesCombined t ON t.itemTypeID = i.itemTypeID
            LEFT JOIN libraries l ON l.libraryID = i.libraryID
            LEFT JOIN groups g ON g.libraryID = i.libraryID
            WHERE t.typeName NOT IN ({marks})
              AND i.itemID NOT IN (SELECT itemID FROM deletedItems)""",
        SKIP_TYPES,
    ).fetchall()
    fields: dict[int, dict] = {r[0]: {} for r in rows}
    fmarks = ",".join("?" * len(FIELDS))
    for item_id, name, value in conn.execute(
        f"""SELECT d.itemID, f.fieldName, v.value FROM itemData d
            JOIN fieldsCombined f ON f.fieldID = d.fieldID
            JOIN itemDataValues v ON v.valueID = d.valueID
            WHERE f.fieldName IN ({fmarks})""",
        FIELDS,
    ):
        if item_id in fields:
            fields[item_id][name] = str(value)
    creators: dict[int, list] = {}
    for item_id, first, last in conn.execute(
        """SELECT ic.itemID, c.firstName, c.lastName FROM itemCreators ic
           JOIN creators c ON c.creatorID = ic.creatorID ORDER BY ic.itemID, ic.orderIndex"""
    ):
        creators.setdefault(item_id, []).append((first or "", last or ""))
    tags: dict[int, list] = {}
    for item_id, name in conn.execute(
        "SELECT it.itemID, t.name FROM itemTags it JOIN tags t ON t.tagID = it.tagID ORDER BY t.name"
    ):
        tags.setdefault(item_id, []).append(name)

    out = []
    for item_id, key, type_name, library_type, group_id in rows:
        f = fields[item_id]
        if library_type == "group" and group_id is not None:
            link = f"zotero://select/groups/{group_id}/items/{key}"
        else:
            link = f"zotero://select/library/items/{key}"
        doi = normalise_doi(f.get("DOI")) or normalise_doi(
            (re.search(r"^DOI:\s*(\S+)", f.get("extra") or "", re.M) or [None, None])[1])
        out.append(Ref(
            title=f.get("title", "").strip(),
            authors=creators.get(item_id, []),
            year=_year(f.get("date")),
            venue=next((f[v] for v in VENUE_FIELDS if f.get(v)), None),
            doi=doi,
            url=f.get("url") or (f"https://doi.org/{doi}" if doi else None),
            abstract=(f.get("abstractNote") or "").strip() or None,
            tags=tags.get(item_id, []),
            item_type=type_name,
            zotero_key=key,
            zotero_link=link,
            stored_citekey=_stored_citekey(f),
        ))
    return out


def known(refs: list[Ref]) -> tuple[set[str], set[str]]:
    """(DOIs, normalised titles) of the library, to skip papers the owner already has."""
    return {r.doi for r in refs if r.doi}, {normalise_title(r.title) for r in refs if r.title}


def find(refs: list[Ref], query: str) -> list[Ref]:
    """Items matching a DOI, a citekey, or all the words of a title (case and accents ignored)."""
    doi = normalise_doi(query)
    if doi:
        return [r for r in refs if r.doi == doi]
    q = query.strip()
    if re.fullmatch(r"[A-Za-z][\w:-]*\d{4}[\w:-]*", q):  # citekeys carry a year
        hits = [r for r in refs if r.citekey.lower() == q.lower()]
        if hits:
            return hits
    words = re.findall(r"[a-z0-9]+", ascii_lower(q))
    if not words:
        return []
    return [r for r in refs if all(w in normalise_title(r.title).split() for w in words)]
