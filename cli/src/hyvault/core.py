"""Repo root, folders, and reading/writing items (Markdown + YAML frontmatter)."""

from __future__ import annotations

import os
import re
import socket
import subprocess
import unicodedata
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml

from .errors import VaultError
from .settings import Settings, load as settings  # noqa: F401  (core.settings(root))

# Top-level content folders and the item type they hold (None: any type).
FOLDER_TYPES = {
    "inbox": "capture",
    "tasks": "task",
    "projects": "project",
    "notes": "note",
    "admin": "note",
    "journal": "journal",
    "watches": "watch",
    "handoff": "handoff",
    "briefs": "brief",
    "archive": None,
}
# notes/<folder>/ -> note kind
NOTE_FOLDERS = {
    "fleeting": "fleeting",
    "permanent": "permanent",
    "literature": "literature",
    "drafts": "draft",
    "personal": "personal",
    "reference": "reference",
}
# Folders that hold code, setup or generated files, never items.
SKIP_DIRS = {"app", "tools", "schemas", "examples", "setup", "docs", "skills", "knowledge", "map"}
ROOT_FILES = {"README.md", "AGENTS.md", "CLAUDE.md", "config.yaml"}

SLUG_RE = r"[a-z0-9]+(?:-[a-z0-9]+)*"


# ---------------------------------------------------------------- repo root

def is_root(path: Path) -> bool:
    """A data repository: it has `.hyvault/`, or config.yaml next to tasks/ or notes/."""
    return (path / ".hyvault").is_dir() or (
        (path / "config.yaml").is_file() and any((path / d).is_dir() for d in ("tasks", "notes")))


def default_file() -> Path:
    """Where `hyvault use` remembers the vault of this computer."""
    base = os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config"
    return Path(base).expanduser() / "hyvault" / "root"


def as_root(given: str | Path) -> Path:
    path = Path(given).expanduser().resolve()
    if not is_root(path):
        raise VaultError(f"{path} is not a vault (no .hyvault/, nor config.yaml with tasks/ or notes/)")
    return path


def use(path: Path) -> Path:
    """Make a vault the one used outside any vault."""
    root = as_root(path)
    default_file().parent.mkdir(parents=True, exist_ok=True)
    default_file().write_text(f"{root}\n", encoding="utf-8")
    return root


def find_root(explicit: str | Path | None = None) -> Path:
    """--root, then $HYVAULT_ROOT, then the cwd and its parents, then the vault chosen with `hyvault use`."""
    for given in (explicit, os.environ.get("HYVAULT_ROOT")):
        if given:
            return as_root(given)
    here = Path.cwd()
    for path in (here, *here.parents):
        if is_root(path):
            return path
    if default_file().is_file() and (saved := default_file().read_text(encoding="utf-8").strip()):
        return as_root(saved)
    raise VaultError("no vault here: run inside your data repository, pass --root, or choose one with `hyvault use PATH`")


def repo_files(root: Path) -> list[str]:
    """Files that are tracked or would be committed (git), else every file outside dot-dirs."""
    try:
        out = subprocess.run(
            ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
            cwd=root, capture_output=True, text=True, check=True,
        ).stdout
        names = {n for n in out.split("\0") if n}
    except (subprocess.CalledProcessError, FileNotFoundError):
        names = set()
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if not d.startswith(".")]
            dirnames[:] = [d for d in dirnames if d not in {"node_modules", "__pycache__", "dist"}]
            for f in filenames:
                names.add((Path(dirpath) / f).relative_to(root).as_posix())
    return sorted(n for n in names if (root / n).is_file() and not (root / n).is_symlink())


def is_content(rel: str) -> bool:
    parts = rel.split("/")
    return (
        rel.endswith(".md")
        and len(parts) >= 2
        and parts[0] in FOLDER_TYPES
        and not any(p.startswith(".") for p in parts)
    )


def folder_rule(rel: str) -> tuple[str | None, str | None]:
    """(expected type, expected note kind) for a content path. Type None = any (archive/)."""
    parts = rel.split("/")
    top = parts[0]
    if top == "notes":
        return "note", NOTE_FOLDERS.get(parts[1]) if len(parts) > 2 else None
    if top == "admin":
        return "note", "reference"
    return FOLDER_TYPES[top], None


# ---------------------------------------------------------------- frontmatter

class FrontmatterError(ValueError):
    pass


def split_frontmatter(text: str) -> tuple[str, str]:
    """(frontmatter YAML, body). The body is returned exactly as written."""
    lines = text.splitlines(keepends=True)
    if not lines or lines[0].rstrip("\r\n") != "---":
        raise FrontmatterError("no frontmatter: the file must start with a `---` line")
    for i in range(1, len(lines)):
        if lines[i].rstrip("\r\n") == "---":
            return "".join(lines[1:i]), "".join(lines[i + 1:])
    raise FrontmatterError("frontmatter is not closed by a `---` line")


def normalise(value):
    """YAML dates and date-times -> ISO strings, recursively."""
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, dict):
        return {k: normalise(v) for k, v in value.items()}
    if isinstance(value, list):
        return [normalise(v) for v in value]
    return value


def parse(text: str) -> tuple[dict, str]:
    fm, body = split_frontmatter(text)
    try:
        meta = yaml.safe_load(fm)
    except yaml.YAMLError as e:
        mark = getattr(e, "problem_mark", None)
        where = f" (frontmatter line {mark.line + 1})" if mark else ""
        raise FrontmatterError(f"frontmatter is not valid YAML{where}: {getattr(e, 'problem', e)}") from None
    if meta is None:
        meta = {}
    if not isinstance(meta, dict):
        raise FrontmatterError("frontmatter must be a mapping of `key: value` lines")
    return normalise(meta), body


@dataclass
class Item:
    path: Path
    meta: dict
    body: str

    @property
    def stem(self) -> str:
        return self.path.stem


def read_item(path: Path) -> Item:
    meta, body = parse(path.read_text(encoding="utf-8"))
    return Item(path, meta, body)


def items(root: Path, folder: str) -> list[Item]:
    """Readable items under a folder; files that do not parse are skipped (`hyvault check` reports them)."""
    out = []
    for path in sorted((root / folder).rglob("*.md")):
        try:
            out.append(read_item(path))
        except (FrontmatterError, OSError):
            continue
    return out


DATE_LIKE = re.compile(r"^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$")


def dump_value(value) -> str:
    """One YAML value on one line. Dates stay unquoted."""
    if isinstance(value, str) and DATE_LIKE.match(value):
        return value
    out = yaml.safe_dump(value, allow_unicode=True, default_flow_style=True, width=10**9, sort_keys=False)
    return out.removesuffix("\n...\n").strip()


def render(meta: dict, body: str) -> str:
    lines = [f"{k}: {dump_value(v)}\n" for k, v in meta.items() if v is not None]
    if body and not body.endswith("\n"):
        body += "\n"
    return "---\n" + "".join(lines) + "---\n" + body


KEY_LINE = re.compile(r"^([A-Za-z_][A-Za-z0-9_-]*)\s*:(\s|$)")


def set_fields(text: str, updates: dict) -> str:
    """Change only the given top-level keys (None deletes); every other byte stays as it was."""
    lines = text.splitlines(keepends=True)
    split_frontmatter(text)  # raises if there is no frontmatter
    end = next(i for i in range(1, len(lines)) if lines[i].rstrip("\r\n") == "---")
    # Group the frontmatter into blocks: a key line plus its indented continuation lines.
    blocks: list[tuple[str | None, list[str]]] = []
    for line in lines[1:end]:
        m = KEY_LINE.match(line)
        continuation = line[:1] in (" ", "\t") or line.startswith("- ")
        if m or not continuation or not blocks:
            blocks.append((m.group(1) if m else None, [line]))
        else:
            blocks[-1][1].append(line)
    todo = dict(updates)
    out = []
    for key, block in blocks:
        if key is not None and key in todo:
            value = todo.pop(key)
            if value is not None:
                out.append(f"{key}: {dump_value(value)}\n")
        else:
            out.extend(block)
    if out and not out[-1].endswith("\n"):
        out[-1] += "\n"
    out.extend(f"{k}: {dump_value(v)}\n" for k, v in todo.items() if v is not None)
    return "".join([lines[0], *out, *lines[end:]])


# ---------------------------------------------------------------- names, time, host

_ASCII_FIXES = str.maketrans({"œ": "oe", "Œ": "OE", "æ": "ae", "Æ": "AE", "ß": "ss", "ø": "o", "Ø": "O"})


def slugify(text: str, max_words: int = 8, max_len: int = 60) -> str:
    ascii_text = unicodedata.normalize("NFKD", text.translate(_ASCII_FIXES))
    ascii_text = ascii_text.encode("ascii", "ignore").decode().lower()
    words = re.findall(r"[a-z0-9]+", ascii_text)[:max_words]
    slug = "-".join(words)[:max_len].strip("-")
    return slug or "item"


def unique_path(folder: Path, stem: str, sep: str = "-") -> Path:
    """folder/stem.md, or stem-2.md, stem-3.md ... if taken."""
    path, n = folder / f"{stem}.md", 2
    while path.exists():
        path, n = folder / f"{stem}{sep}{n}.md", n + 1
    return path


def now(root: Path) -> datetime:
    return datetime.now(ZoneInfo(settings(root).timezone))


def stamp(moment: datetime) -> str:
    """`created` value: YYYY-MM-DDTHH:MM, local time."""
    return moment.strftime("%Y-%m-%dT%H:%M")


def host() -> str:
    name = os.environ.get("HYVAULT_HOST") or socket.gethostname().split(".")[0]
    return re.sub(r"[^A-Za-z0-9._-]", "", name).lower() or "unknown"


def me() -> str:
    """Who a coding agent is in `source`, `from` and commit messages."""
    return f"code@{host()}"
