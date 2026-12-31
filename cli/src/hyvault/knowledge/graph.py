"""Related notes and the graph (wikilink edges + similarity edges)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import TYPE_CHECKING

from .notes import Note

if TYPE_CHECKING:
    import numpy as np

Pair = frozenset  # an unordered pair of note paths


def refused_pairs(root: Path) -> set[Pair]:
    """Pairs the owner refused in the app (knowledge/refused.json, `{"pairs": [[a, b], ...]}`), order-insensitive."""
    path = root / "knowledge" / "refused.json"
    if not path.is_file():
        return set()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return set()
    out = set()
    for pair in data.get("pairs", []) if isinstance(data, dict) else []:
        if isinstance(pair, list) and len(pair) == 2 and all(isinstance(p, str) for p in pair) and pair[0] != pair[1]:
            out.add(Pair(pair))
    return out


def _ranked(i: int, notes: list[Note], sims: np.ndarray, blocked: set[Pair], min_score: float):
    """Other notes ranked by similarity to note i, at or above min_score, skipping blocked pairs."""
    out = []
    for j in range(len(notes)):
        if j == i:
            continue
        score = round(float(sims[i, j]), 3)
        if score < min_score or Pair((notes[i].path, notes[j].path)) in blocked:
            continue
        out.append((score, notes[j].path))
    out.sort(key=lambda x: (-x[0], x[1]))
    return out


def related(notes: list[Note], sims: np.ndarray, blocked: set[Pair], top: int = 5,
            min_score: float = 0.45) -> dict[str, list[dict]]:
    """Up to `top` related notes per note, best first. `blocked`: refused or already linked pairs."""
    return {
        n.path: [{"path": p, "score": s} for s, p in _ranked(i, notes, sims, blocked, min_score)[:top]]
        for i, n in enumerate(notes)
    }


def graph(notes: list[Note], theme_of: dict[str, str], links: set[tuple[str, str]], sims: np.ndarray,
          blocked: set[Pair], min_score: float = 0.6, per_node: int = 3) -> dict:
    """Nodes, `link` edges (wikilinks, directed) and `similar` edges (each node's best `per_node` above
    `min_score`, undirected, source < target)."""
    nodes = [
        {"id": n.path, "title": n.title, "kind": n.kind, "theme": theme_of.get(n.path), "tags": n.tags}
        for n in notes
    ]
    edges = [{"source": s, "target": t, "kind": "link", "weight": 1.0} for s, t in sorted(links)]
    similar: dict[tuple[str, str], float] = {}
    for i in range(len(notes)):
        for score, path in _ranked(i, notes, sims, blocked, min_score)[:per_node]:
            similar[tuple(sorted((notes[i].path, path)))] = score
    edges += [{"source": s, "target": t, "kind": "similar", "weight": w} for (s, t), w in sorted(similar.items())]
    return {"nodes": nodes, "edges": edges}
