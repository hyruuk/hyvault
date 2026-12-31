"""The notes the knowledge jobs read: titles, tags, cleaned text, wikilinks."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

from .. import core

# Folders whose `type: note` items are read. archive/ stays out of sight.
NOTE_DIRS = ("notes", "admin")

WIKILINK = re.compile(r"!?\[\[([^\[\]\n]+?)\]\]")
MD_LINK = re.compile(r"!?\[([^\]\n]*)\]\([^)\n]*\)")
URL = re.compile(r"(?:https?://|www\.)\S+|zotero://\S+")
CODE_FENCE = re.compile(r"```.*?```", re.S)  # code and ```mermaid blocks
HTML_TAG = re.compile(r"<[^>\n]+>")
MD_MARKS = re.compile(r"(^|\s)#{1,6}\s|[*_`>|~=]+|^\s*[-+]\s+(\[[ xX]\]\s*)?|^\s*\d+\.\s+", re.M)


def key(title: str) -> str:
    """Case- and Unicode-insensitive form of a note title, for wikilink resolution."""
    return unicodedata.normalize("NFC", title).strip().casefold()


def link_target(inner: str) -> str:
    """`Title|alias`, `Title#heading`, `Title^block`, `folder/Title.md` -> `Title`."""
    target = re.split(r"[|#^]", inner, maxsplit=1)[0].strip()
    target = target.rsplit("/", 1)[-1]
    return target.removesuffix(".md").strip()


def link_text(inner: str) -> str:
    """What a reader sees for `[[inner]]`: the alias, else the title."""
    if "|" in inner:
        return inner.split("|", 1)[1].strip()
    return link_target(inner)


def wikilinks(body: str) -> list[str]:
    """Titles named by the wikilinks of a body, in order, without duplicates."""
    seen: dict[str, None] = {}
    for m in WIKILINK.finditer(body):
        target = link_target(m.group(1))
        if target:
            seen.setdefault(target, None)
    return list(seen)


def clean(text: str) -> str:
    """Markdown to plain prose: no code fences, URLs, link syntax, HTML, emphasis marks."""
    text = CODE_FENCE.sub(" ", text)
    text = WIKILINK.sub(lambda m: link_text(m.group(1)), text)
    text = MD_LINK.sub(lambda m: m.group(1), text)
    text = URL.sub(" ", text)
    text = HTML_TAG.sub(" ", text)
    text = MD_MARKS.sub(" ", text)
    text = re.sub(r"[ \t]+", " ", text)
    return re.sub(r"\n\s*\n+", "\n\n", text).strip()


@dataclass
class Note:
    path: str  # relative to the vault root, posix
    title: str  # file stem
    kind: str
    tags: list[str]
    body: str
    links: list[str] = field(default_factory=list)  # titles named by [[wikilinks]]

    @property
    def text(self) -> str:
        """What gets embedded and counted: title, tags, cleaned body."""
        parts = [self.title]
        if self.tags:
            parts.append(" ".join(self.tags))
        body = clean(self.body)
        if body:
            parts.append(body)
        return "\n\n".join(parts)


def without_lines(body: str, ignored: tuple[re.Pattern, ...]) -> str:
    """The body without the lines that match one of these patterns (config.yaml `knowledge.ignore_lines`): what
    a recorder or an import adds to many notes says nothing about them."""
    if not ignored:
        return body
    return "".join(line for line in body.splitlines(keepends=True)
                   if not any(p.fullmatch(line.strip()) for p in ignored))


def collect(root: Path) -> list[Note]:
    """Every readable `type: note` item in notes/ and admin/, sorted by path."""
    ignored = core.settings(root).ignore_lines
    out = []
    for folder in NOTE_DIRS:
        for item in core.items(root, folder):
            if item.meta.get("type") != "note":
                continue
            rel = item.path.relative_to(root).as_posix()
            tags = item.meta.get("tags") or []
            if not isinstance(tags, list):
                tags = [tags]
            out.append(Note(
                path=rel,
                title=item.stem,
                kind=str(item.meta.get("kind") or ""),
                tags=[str(t) for t in tags],
                body=without_lines(item.body, ignored),
                links=wikilinks(item.body),
            ))
    return sorted(out, key=lambda n: n.path)


def resolve_links(notes: list[Note]) -> set[tuple[str, str]]:
    """(source path, target path) for each wikilink that names an existing note (by file stem)."""
    by_title: dict[str, str] = {}
    for n in notes:  # sorted by path: the first note with a title wins on duplicates
        by_title.setdefault(key(n.title), n.path)
    pairs = set()
    for n in notes:
        for title in n.links:
            target = by_title.get(key(title))
            if target and target != n.path:
                pairs.add((n.path, target))
    return pairs
