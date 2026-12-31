"""The owner's own themes, read from the vault's themes file (config.yaml `themes_file`), without any computation.

`## Themes by tag` (or `## Thèmes par tag`): one line per theme, ``- `garden` : The garden``. Without that section,
themes are clusters of notes (themes.py), and `## Themes` (or `## Thèmes`) can name them: `- t03: The garden`.
"""

from __future__ import annotations

import re
import unicodedata
from pathlib import Path

from ..settings import load

DIVERS = "t00"  # small clusters and lone notes


def bare(word: str) -> str:
    return unicodedata.normalize("NFKD", word).encode("ascii", "ignore").decode() or word


def _heading(line: str) -> str | None:
    """A Markdown heading's text without accents, case or final colon; None for another line."""
    m = re.match(r"^#{1,6}\s+(.*)$", line)
    return " ".join(bare(m[1]).lower().rstrip(" :#").split()) if m else None


def _section(root: Path, *titles: str) -> list[str]:
    """Lines of the themes file under the headings with one of these texts (see _heading), up to the next heading."""
    path = root / load(root).themes_file
    if not path.is_file():
        return []
    out, inside = [], False
    for line in path.read_text(encoding="utf-8").splitlines():
        title = _heading(line)
        if title is not None:
            inside = title in titles
        elif inside:
            out.append(line)
    return out


def overrides(root: Path) -> dict[str, str]:
    """Names of clustered themes, from the `## Themes` section: lines `- t03: Name`."""
    found = (re.match(r"^\s*[-*]\s*(t\d+)\s*[:—–]\s*(.+?)\s*$", line) for line in _section(root, "themes"))
    return {m[1]: m[2] for m in found if m}


TAG_LINE = re.compile(r"^\s*[-*+]\s+(?:`\s*#?([^\s`]+)\s*`|#?([^\s`:—–]+))\s*(?:(?:[:—–]|-\s)\s*(.*?))?\s*$")


def tag_themes(root: Path) -> list[tuple[str, str]]:
    """(tag, name) of the themes the owner chose, in their order: the `## Themes by tag` section, lines
    ``- `garden` : The garden`` (the name defaults to the tag). Empty without such a section."""
    out: dict[str, tuple[str, str]] = {}
    for line in _section(root, "themes by tag", "themes by tags", "themes par tag", "themes par tags"):
        if m := TAG_LINE.match(line):
            tag = m[1] or m[2]
            out.setdefault(tag_key(tag), (tag, m[3] or tag))
    return list(out.values())


def tag_key(tag: str) -> str:
    """What two spellings of a tag share: no `#`, no accents, no case."""
    return bare(tag.strip().lstrip("#")).lower()
