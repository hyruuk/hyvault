"""Who uses the vault, where and in which language: config.yaml, then .hyvault/install.json, then defaults."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml

from .errors import VaultError

ROLE = re.compile(r"[a-z][a-z0-9-]{0,39}")  # same rule as app/src/roles.ts
RESERVED = {"any", "app", "action", "code", "migration"}
LANGUAGES = ("en", "fr")


@dataclass(frozen=True)
class Settings:
    timezone: str = "UTC"
    language: str = "en"
    owner: str = "owner"
    agent: str = "agent"
    themes_file: str = "docs/themes.md"  # the themes the owner chose (knowledge/tags.py)
    lists_dir: str = "notes/personal/lists/"  # one list per file: books, gifts...
    not_drawn: tuple[str, ...] = ()  # folders whose notes the map never brings back by chance
    ignore_lines: tuple[re.Pattern, ...] = ()  # lines that say nothing about a note (knowledge)
    knowledge: dict = field(default_factory=dict)  # knowledge/job.py DEFAULTS to override

    @property
    def parties(self) -> tuple[str, ...]:
        """Who can send or receive a message, as written in its file name."""
        return (self.owner, self.agent, "code", "app", "action", "any")


def config(root: Path) -> dict:
    """config.yaml as it is ({} without one)."""
    path = root / "config.yaml"
    if not path.is_file():
        return {}
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    except yaml.YAMLError as e:
        raise VaultError(f"config.yaml is not valid YAML: {getattr(e, 'problem', e)}") from None
    if not isinstance(data, dict):
        raise VaultError("config.yaml must be a mapping of `key: value` lines")
    return data


def _installed(root: Path) -> dict:
    """The installation file read by app/scripts/update.py, if there is one."""
    try:
        data = json.loads((root / ".hyvault" / "install.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _folder(value: object, name: str) -> str:
    path = str(value).strip("/")
    if not path or ".." in path.split("/"):
        raise VaultError(f"config.yaml: {name} must be a folder of the vault")
    return path + "/"


def _section(conf: dict, name: str) -> dict:
    value = conf.get(name) or {}
    if not isinstance(value, dict):
        raise VaultError(f"config.yaml: `{name}` must be a mapping")
    return value


def _list(value: object) -> list:
    return value if isinstance(value, list) else [] if value is None else [value]


def load(root: Path) -> Settings:
    conf = config(root)
    both = {**_installed(root), **conf}
    given = {}
    for name, key in (("timezone", "timezone"), ("language", "language"), ("owner", "owner_id"),
                      ("agent", "agent_id"), ("themes_file", "themes_file")):
        if both.get(key):
            given[name] = str(both[key])
    pages, knowledge = _section(conf, "map"), _section(conf, "knowledge")
    if pages.get("lists"):
        given["lists_dir"] = _folder(pages["lists"], "map.lists")
    given["not_drawn"] = tuple(_folder(f, "map.not_drawn") for f in _list(pages.get("not_drawn")))
    try:
        given["ignore_lines"] = tuple(re.compile(str(p), re.I) for p in _list(knowledge.get("ignore_lines")))
    except re.error as e:
        raise VaultError(f"config.yaml: knowledge.ignore_lines: {e}") from None
    given["knowledge"] = knowledge
    found = Settings(**given)

    try:
        ZoneInfo(found.timezone)
    except (KeyError, ValueError, OSError):
        raise VaultError(f"unknown timezone {found.timezone!r} (config.yaml)") from None
    if found.language not in LANGUAGES:
        raise VaultError(f"unknown language {found.language!r} (config.yaml: {', '.join(LANGUAGES)})")
    for role in (found.owner, found.agent):
        if not ROLE.fullmatch(role) or role in RESERVED:
            raise VaultError(f"invalid role {role!r}: lowercase letters, digits and hyphens, not {', '.join(sorted(RESERVED))}")
    if found.owner == found.agent:
        raise VaultError("owner_id and agent_id must differ")
    return found
