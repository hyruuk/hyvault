"""`hyvault lit`: a literature note from a Zotero item (or OpenAlex, for a DOI not in Zotero)."""

from __future__ import annotations

import re
from pathlib import Path

from . import check, core, zotero
from .commands import save
from .core import VaultError
from .texts import Texts, texts

MAX_AUTHORS = 10
TITLE_WORDS = 8


def short_title(ref: zotero.Ref, words: Texts) -> str:
    """`<Author> <Year> <first words of the title>`, safe as a note file name."""
    last = ref.authors[0][1] if ref.authors else ""
    kept = ref.title.split()[:TITLE_WORDS]
    while len(kept) > 1 and kept[-1].lower().strip(".,;:") in zotero.TITLE_SKIP:
        kept.pop()  # no dangling "in the"
    title = " ".join(kept)
    name = " ".join(x for x in (last, ref.year, title) if x)
    name = "".join(" " if c in check.FORBIDDEN_TITLE_CHARS else c for c in name)
    name = re.sub(r"\s+", " ", name).strip(" .,;-")
    return name[:90].rstrip() or words.untitled


def tag(value: str) -> str | None:
    t = re.sub(r"\s+", "-", value.strip().lower()).lstrip("#")
    return t or None


def render(ref: zotero.Ref, moment, words: Texts) -> tuple[dict, str]:
    meta = {
        "type": "note",
        "kind": "literature",
        "id": f"{moment:%Y%m%d%H%M%S}",
        "created": core.stamp(moment),
        "source": core.me(),
        "tags": list(dict.fromkeys(t for t in (tag(x) for x in ref.tags) if t)) or None,
        "citekey": ref.citekey,
        "doi": ref.doi,
        "url": ref.url,
        "zotero": ref.zotero_link,
    }
    names = ref.author_names()
    authors = ", ".join(names[:MAX_AUTHORS]) + (" et al." if len(names) > MAX_AUTHORS else "")
    lines = [f"# {ref.title}", ""]
    colon = words.colon
    lines += [f"**{words.authors}**{colon} {authors or '—'}  ", f"**{words.venue}**{colon} {ref.venue or '—'}  ",
              f"**{words.year}**{colon} {ref.year or '—'}", "",
              f"## {words.abstract}", "", ref.abstract or words.no_abstract, "",
              f"## {words.notes}", "", f"## {words.links}", ""]
    return meta, "\n".join(lines)


def from_openalex(work: dict) -> zotero.Ref:
    from .knowledge.papers import abstract

    doi = zotero.normalise_doi(work.get("doi"))
    authors = []
    for a in work.get("authorships") or []:
        name = ((a.get("author") or {}).get("display_name") or "").strip()
        if name:
            first, _, last = name.rpartition(" ")
            authors.append((first, last))
    source = ((work.get("primary_location") or {}).get("source") or {})
    year = work.get("publication_year")
    return zotero.Ref(
        title=work.get("title") or work.get("display_name") or "",
        authors=authors,
        year=str(year) if year else None,
        venue=source.get("display_name"),
        doi=doi,
        url=f"https://doi.org/{doi}" if doi else work.get("id"),
        abstract=abstract(work.get("abstract_inverted_index")) or None,
    )


def existing(root: Path, ref: zotero.Ref) -> Path | None:
    for item in core.items(root, "notes/literature"):
        doi = zotero.normalise_doi(str(item.meta.get("doi") or ""))
        if (ref.doi and doi == ref.doi) or (item.meta.get("citekey") and item.meta.get("citekey") == ref.citekey):
            return item.path
    return None


def lookup(root: Path, query: str, zotero_db: Path | None = None, api=None) -> zotero.Ref:
    copy = zotero.snapshot(root, zotero_db)
    hits = zotero.find(zotero.load(copy), query) if copy else []
    # The same paper can sit in the personal library and in group libraries: keep one, personal first.
    same = {r.doi or zotero.normalise_title(r.title) for r in hits}
    if len(same) == 1:
        hits = sorted(hits, key=lambda r: "/groups/" in (r.zotero_link or ""))[:1]
    if len(hits) == 1:
        return hits[0]
    if len(hits) > 1:
        listing = "\n".join(f"  {r.citekey}  {r.year or '?'}  {r.title[:80]}" for r in hits[:10])
        more = f"\n  … and {len(hits) - 10} more" if len(hits) > 10 else ""
        raise VaultError(f"{len(hits)} Zotero items match {query!r}; be more precise (DOI or citekey):\n{listing}{more}")
    doi = zotero.normalise_doi(query)
    if not doi:
        where = "in Zotero" if copy else "(no Zotero database found)"
        raise VaultError(f"nothing matches {query!r} {where}; give a DOI to use OpenAlex")
    from .knowledge.papers import OpenAlex

    work = (api or OpenAlex()).by_doi(doi)
    if not work:
        raise VaultError(f"DOI {doi} is neither in Zotero nor in OpenAlex")
    return from_openalex(work)


def lit(root: Path, query: str, zotero_db: Path | None = None, api=None, **opts) -> tuple[Path, list]:
    ref = lookup(root, query, zotero_db, api)
    if not ref.title:
        raise VaultError("the item has no title")
    already = existing(root, ref)
    if already:
        raise VaultError(f"a literature note already exists: {already.relative_to(root).as_posix()}")
    words = texts(root)
    meta, body = render(ref, core.now(root), words)
    path = core.unique_path(root / "notes" / "literature", short_title(ref, words), sep=" ")
    return path, save(root, {path: core.render(meta, body)}, f'add literature note "{path.stem}"', **opts)
