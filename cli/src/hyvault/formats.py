"""The formats and rules that come with hyvault, and the copy of them kept in a vault for its agents."""

from __future__ import annotations

import json
from functools import cache
from importlib.resources import files
from pathlib import Path
from typing import Callable

from jsonschema import Draft202012Validator

from . import __version__
from .errors import VaultError
from .settings import Settings, load
from .texts import LANGUAGES

FILES = files("hyvault") / "files"
TYPES = ("brief", "capture", "handoff", "journal", "note", "project", "task", "watch")
SKILLS = ("connect-phone", "file-captures", "fill-in-task", "first-conversation", "link-notes", "morning-brief", "organize-tasks", "put-online",
          "sort-notes", "weekly-review")
FOLDER = ".hyvault"
# The number of the file formats, kept in .hyvault/format (none: 1). Adding an optional field does not change it.
FORMAT = 1
# From each older format to the next: change the files of the vault, return those that changed.
CONVERSIONS: dict[int, Callable[[Path], list[Path]]] = {}


def schema(kind: str, owner: str, agent: str) -> str:
    """A type's JSON schema, with the vault's role names."""
    text = (FILES / "schemas" / f"{kind}.schema.json").read_text(encoding="utf-8")
    return text.replace("(owner|agent|", f"({owner}|{agent}|").replace(": owner, agent, ", f": {owner}, {agent}, ")


@cache
def validator(kind: str, owner: str, agent: str) -> Draft202012Validator:
    return Draft202012Validator(json.loads(schema(kind, owner, agent)))


def fill(name: str, settings: Settings) -> str:
    """A text of files/ with the vault's role names and settings."""
    text = (FILES / name).read_text(encoding="utf-8")
    values = {"owner": settings.owner, "agent": settings.agent, "lists": settings.lists_dir,
              "themes": settings.themes_file, "version": __version__,
              "links": LANGUAGES[settings.language].links}
    for key, value in values.items():
        text = text.replace("{{" + key + "}}", value)
    return text


def written_version(root: Path) -> str | None:
    """The hyvault version whose rules and formats the vault holds."""
    try:
        return (root / FOLDER / "version").read_text(encoding="utf-8").strip() or None
    except OSError:
        return None


def written_format(root: Path) -> int:
    path = root / FOLDER / "format"
    if not path.is_file():
        return 1
    text = path.read_text(encoding="utf-8").strip()
    if not text.isdecimal():
        raise VaultError(f"{FOLDER}/format should hold a number, not {text!r}")
    return int(text)


def require(root: Path) -> None:
    """Stop before reading or writing files whose format is not the one this version knows."""
    found = written_format(root)
    if found > FORMAT:
        raise VaultError(f"this vault uses format {found} and hyvault {__version__} knows {FORMAT}: update hyvault")
    if found < FORMAT:
        raise VaultError(f"this vault uses format {found}, hyvault {__version__} uses {FORMAT}: run `hyvault sync` to convert it")


def sync(root: Path) -> list[Path]:
    """Convert the files if their format is older, then write the rules, skills, schemas, version and format in
    .hyvault/. The files that changed."""
    changed = []
    found = written_format(root)
    if found > FORMAT:
        require(root)
    for number in range(found, FORMAT):
        changed += CONVERSIONS[number](root)
    settings = load(root)
    wanted = {"rules.md": fill("rules.md", settings), "version": __version__ + "\n", "format": f"{FORMAT}\n"}
    wanted |= {f"schemas/{k}.schema.json": schema(k, settings.owner, settings.agent) for k in TYPES}
    wanted |= {f"skills/{s}/SKILL.md": fill(f"skills/{s}/SKILL.md", settings) for s in SKILLS}
    for name, text in wanted.items():
        path = root / FOLDER / name
        if not path.is_file() or path.read_text(encoding="utf-8") != text:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
            changed.append(path)
    return list(dict.fromkeys(changed))
