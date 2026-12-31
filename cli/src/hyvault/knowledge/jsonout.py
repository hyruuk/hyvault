"""Generated JSON: sorted keys, one entry per line down to a given depth (small diffs), rewritten only on change."""

from __future__ import annotations

import json
from pathlib import Path


def dumps(obj, depth: int = 2, indent: int = 0) -> str:
    """Pretty-print containers down to `depth` levels, one element per line; deeper values stay compact."""
    if depth <= 0 or not isinstance(obj, (dict, list)) or not obj:
        return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    pad = " " * (indent + 1)
    if isinstance(obj, dict):
        body = [f"{pad}{json.dumps(k, ensure_ascii=False)}:{dumps(obj[k], depth - 1, indent + 1)}" for k in sorted(obj)]
        return "{\n" + ",\n".join(body) + "\n" + " " * indent + "}"
    body = [pad + dumps(v, depth - 1, indent + 1) for v in obj]
    return "[\n" + ",\n".join(body) + "\n" + " " * indent + "]"


def _content(obj):
    return {k: v for k, v in obj.items() if k != "generated"} if isinstance(obj, dict) else obj


def load(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def write(path: Path, obj: dict, depth: int = 2) -> bool:
    """Write `obj` unless the file already holds the same content (ignoring `generated`). True if written."""
    old = load(path) if path.is_file() else None
    if old is not None and _content(old) == _content(json.loads(json.dumps(obj))):
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(dumps(obj, depth) + "\n", encoding="utf-8")
    return True
