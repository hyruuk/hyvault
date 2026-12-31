"""The formats and rules that come with hyvault, and the copy of them kept in a vault for its agents."""

from __future__ import annotations

import json
from functools import cache
from importlib.resources import files
from pathlib import Path

from jsonschema import Draft202012Validator

from . import __version__
from .settings import Settings, load

FILES = files("hyvault") / "files"
TYPES = ("brief", "capture", "handoff", "journal", "note", "project", "task", "watch")
SKILLS = ("file-captures", "fill-in-task", "link-notes", "morning-brief", "weekly-review")
FOLDER = ".hyvault"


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
              "themes": settings.themes_file, "version": __version__}
    for key, value in values.items():
        text = text.replace("{{" + key + "}}", value)
    return text


def written_version(root: Path) -> str | None:
    """The hyvault version whose rules and formats the vault holds."""
    try:
        return (root / FOLDER / "version").read_text(encoding="utf-8").strip() or None
    except OSError:
        return None


def sync(root: Path) -> list[Path]:
    """Write the rules, skills, schemas and version in .hyvault/. The files that changed."""
    settings = load(root)
    wanted = {"rules.md": fill("rules.md", settings), "version": __version__ + "\n"}
    wanted |= {f"schemas/{k}.schema.json": schema(k, settings.owner, settings.agent) for k in TYPES}
    wanted |= {f"skills/{s}/SKILL.md": fill(f"skills/{s}/SKILL.md", settings) for s in SKILLS}
    changed = []
    for name, text in wanted.items():
        path = root / FOLDER / name
        if not path.is_file() or path.read_text(encoding="utf-8") != text:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
            changed.append(path)
    return changed
