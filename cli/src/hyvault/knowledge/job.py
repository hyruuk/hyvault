"""`hyvault knowledge`: embed the notes, then write knowledge/related.json, themes.json and graph.json."""

from __future__ import annotations

import hashlib
import json
import time
from dataclasses import dataclass, field
from pathlib import Path

from .. import core
from ..texts import texts
from . import graph as graphs
from . import jsonout, themes
from .embed import Cache, Embedder, OllamaEmbedder, embed_notes
from .notes import Note, collect, resolve_links

VERSION = 3  # bump when the outputs' format or computation changes: forces a rerun
OUTPUTS = ("related.json", "themes.json", "graph.json")
DEFAULTS = {
    "related_top": 5,
    "related_min": 0.45,  # floor; the bar is also raised to the `related_quantile` of all pair scores
    "related_quantile": 0.90,
    "similar_min": 0.6,
    "similar_quantile": 0.98,
    "similar_per_node": 3,
    "theme_count": None,  # None: about sqrt(number of notes), 8-20 for 150 notes
    "theme_min_size": themes.MIN_THEME_SIZE,
    "theme_outlier_min": themes.OUTLIER_MIN,
    "label_model": themes.LABEL_MODEL,
}


@dataclass
class Result:
    written: list[Path] = field(default_factory=list)
    skipped: bool = False
    stats: dict = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)
    themes: list[dict] = field(default_factory=list)


def cache_dir(root: Path) -> Path:
    return root / ".cache" / "knowledge"


def settings(root: Path) -> dict:
    """DEFAULTS, overridden by the optional `knowledge:` mapping of config.yaml."""
    given = core.settings(root).knowledge
    return DEFAULTS | {k: v for k, v in given.items() if k in DEFAULTS}


def bars(sims, conf: dict) -> tuple[float, float]:
    """Score bars for related notes and similar edges: the configured floor, raised to a quantile of all
    pair scores so that the bar follows the model's scale (bge-m3 puts unrelated notes around 0.45).
    Rounded to 0.01 so adding a note does not move every list."""
    import numpy as np

    related_min, similar_min = conf["related_min"], conf["similar_min"]
    n = len(sims)
    if n >= 20:
        pairs = sims[np.triu_indices(n, 1)]
        if conf.get("related_quantile"):
            related_min = max(related_min, round(float(np.quantile(pairs, conf["related_quantile"])), 2))
        if conf.get("similar_quantile"):
            similar_min = max(similar_min, round(float(np.quantile(pairs, conf["similar_quantile"])), 2))
    return related_min, similar_min


def fingerprint(model: str, notes: list[Note], refused: set, names: dict, conf: dict,
                tag_themes: list = ()) -> str:
    state = {
        "version": VERSION,
        "model": model,
        "notes": [[n.path, n.kind, n.tags, hashlib.sha256(n.text.encode()).hexdigest(), n.links] for n in notes],
        "refused": sorted(sorted(p) for p in refused),
        "names": names,
        "tag_themes": tag_themes,
        "settings": conf,
    }
    return hashlib.sha256(json.dumps(state, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def run(root: Path, force: bool = False, embedder: Embedder | None = None,
        labeler: themes.Labeler | None = None) -> Result:
    t0 = time.monotonic()
    result = Result()
    conf = settings(root)
    out_dir = root / "knowledge"
    notes = collect(root)
    refused = graphs.refused_pairs(root)
    names = themes.overrides(root)
    tag_themes = themes.tag_themes(root)
    embedder = embedder or OllamaEmbedder()
    model = embedder.model
    result.warnings += getattr(embedder, "warnings", [])

    manifest_path = cache_dir(root) / "manifest.json"
    stamp = fingerprint(model, notes, refused, names, conf, tag_themes)
    previous_manifest = jsonout.load(manifest_path) or {}
    if (not force and previous_manifest.get("fingerprint") == stamp
            and all((out_dir / name).is_file() for name in OUTPUTS)):
        result.skipped = True
        result.stats = {"notes": len(notes), "seconds": round(time.monotonic() - t0, 2)}
        return result

    cache = Cache(cache_dir(root) / f"embeddings-{model.replace(':', '_').replace('/', '_')}.npz")
    vectors, embed_stats = embed_notes(notes, embedder, cache)
    sims = vectors @ vectors.T if len(notes) else vectors

    links = resolve_links(notes)
    linked = {graphs.Pair(p) for p in links}
    blocked = refused | linked

    if tag_themes:
        theme_list, theme_of, theme_stats = themes.build_from_tags(notes, tag_themes)
        result.warnings += [f"no note has the theme tag {t['id']!r} yet" for t in theme_list if not t["notes"]]
    else:
        if labeler is None:
            labeler = themes.OllamaLabeler(model=conf["label_model"], cache_path=cache_dir(root) / "labels.json",
                                            words=texts(root))
        previous = (jsonout.load(out_dir / "themes.json") or {}).get("themes", [])
        # Themes made from tags, if the last run had some, do not give their ids to clusters.
        previous = [t for t in previous if t.get("proposed_by") != "tag"]
        theme_list, theme_of, theme_stats = themes.build(
            notes, vectors, previous, names, labeler,
            count=conf["theme_count"], min_size=conf["theme_min_size"], outlier_min=conf["theme_outlier_min"],
            misc=texts(root).misc,
        )
        if getattr(labeler, "failed", False):
            result.warnings.append(f"{conf['label_model']} unavailable: theme names fall back to keywords")

    generated = core.now(root).isoformat(timespec="seconds")
    related_min, similar_min = bars(sims, conf)
    related = graphs.related(notes, sims, blocked, top=conf["related_top"], min_score=related_min)
    graph = graphs.graph(notes, theme_of, links, sims, blocked,
                         min_score=similar_min, per_node=conf["similar_per_node"])
    outputs = {
        "related.json": ({"generated": generated, "model": model, "min_score": related_min, "notes": related}, 2),
        "themes.json": ({"generated": generated, "model": model, "themes": theme_list}, 2),
        "graph.json": ({"generated": generated, "model": model, "min_score": similar_min, **graph}, 2),
    }
    for name, (obj, depth) in outputs.items():
        if jsonout.write(out_dir / name, obj, depth):
            result.written.append(out_dir / name)

    cache.save()
    if hasattr(labeler, "save"):
        labeler.save()
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps({"fingerprint": stamp}), encoding="utf-8")

    result.themes = theme_list
    result.stats = {
        "notes": len(notes), **embed_stats, **theme_stats,
        "related_min": related_min, "similar_min": similar_min,
        "links": len(links), "similar_edges": sum(e["kind"] == "similar" for e in graph["edges"]),
        "seconds": round(time.monotonic() - t0, 2),
    }
    return result
