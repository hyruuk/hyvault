"""Themes: the tags the owner chose (tags.py), else agglomerative clusters of note vectors with a proposed name
and ids stable across runs. c-TF-IDF keywords in both cases."""

from __future__ import annotations

import hashlib
import json
import math
import re
from collections import Counter
from pathlib import Path
from typing import Protocol

import numpy as np

from ..texts import LANGUAGES, Texts
from .notes import Note, clean
from .ollama import Ollama
from .stopwords import ALL as STOPWORDS
from .stopwords import GENERIC, PROFANITY
from .tags import DIVERS, bare, overrides, tag_key, tag_themes  # noqa: F401

MIN_THEME_SIZE = 3
KEYWORDS = 8
LABEL_MODEL = "llama3.1:8b"
OUTLIER_MIN = 0.5  # cosine to the cluster mean below which a note goes to Divers
# Notes of these kinds are clustered apart from the others (personal notes, admin/): a research theme is
# never made of personal lists, and only research themes get paper suggestions.
RESEARCH_KINDS = ("literature", "draft", "fleeting", "reference", "permanent")
NON_RESEARCH_DIRS = ("admin/",)
# In a theme made from a tag, fleeting ideas do not decide: story ideas are fleeting notes as much as
# research ideas are. These kinds do, against personal notes.
SOLID_KINDS = ("literature", "draft", "reference", "permanent")
MIN_SOLID = 2
MIN_LIFT = 1.5  # a keyword's share of the theme's notes over its share of all notes
GENERIC_LIFT = 6.0  # the same, for generic words (stopwords.GENERIC): only when a theme nearly owns them

TOKEN = re.compile(r"[^\W\d_]+(?:-[^\W\d_]+)*")


# ---------------------------------------------------------------- clustering

def is_research_note(note: Note) -> bool:
    return note.kind in RESEARCH_KINDS and not note.path.startswith(NON_RESEARCH_DIRS)


def theme_range(n: int) -> tuple[int, int]:
    """How many themes to aim for with n notes: about 8-20 for 150 notes, fewer for small vaults."""
    lo = max(2, min(8, n // 18))
    hi = max(lo + 1, min(20, n // 6))
    return lo, hi


def theme_count(n: int) -> int:
    """Default number of clusters: about sqrt(n), within theme_range(n)."""
    lo, hi = theme_range(n)
    return min(hi, max(lo, round(math.sqrt(n))))


def cluster(vectors: np.ndarray, count: int | None = None, min_size: int = MIN_THEME_SIZE,
            outlier_min: float = OUTLIER_MIN) -> tuple[np.ndarray, int | None]:
    """(labels, number of clusters asked). Labels 0..k-1 ordered by first member; -1 = Divers.

    Ward linkage on the unit vectors (Euclidean distance between unit vectors is a monotone function of
    the cosine distance). Average linkage on cosine distance chained most real notes into one big theme;
    Ward gives balanced ones. A note whose cosine to its cluster's mean is below `outlier_min`, and every
    cluster left with fewer than `min_size` notes, go to Divers.
    """
    from sklearn.cluster import AgglomerativeClustering

    n = len(vectors)
    if n < 2 * min_size:
        return np.full(n, -1), None
    k = min(n, count or theme_count(n))
    raw = AgglomerativeClustering(n_clusters=k, linkage="ward").fit_predict(vectors)
    for c in set(raw.tolist()):
        members = raw == c
        centroid = vectors[members].mean(axis=0)
        centroid /= np.linalg.norm(centroid) or 1
        raw[members & (vectors @ centroid < outlier_min)] = -1
    sizes = Counter(raw.tolist())
    out = np.full(n, -1)
    order: dict[int, int] = {}
    for i, c in enumerate(raw.tolist()):
        if c >= 0 and sizes[c] >= min_size:
            out[i] = order.setdefault(c, len(order))
    return out, k


def cluster_part(vectors: np.ndarray, count: int | None, min_size: int = MIN_THEME_SIZE,
                 outlier_min: float = OUTLIER_MIN) -> tuple[np.ndarray, int | None]:
    """cluster(), except that a part too small to split (min_size to 2 * min_size - 1 notes) is one theme,
    minus its outliers, rather than Divers."""
    n = len(vectors)
    if not min_size <= n < 2 * min_size:
        return cluster(vectors, count, min_size, outlier_min)
    centroid = vectors.mean(axis=0)
    centroid /= np.linalg.norm(centroid) or 1
    labels = np.where(vectors @ centroid < outlier_min, -1, 0)
    return (labels if (labels == 0).sum() >= min_size else np.full(n, -1)), 1


# ---------------------------------------------------------------- keywords

def tokens(text: str) -> list[str]:
    text = re.sub(r"[’'`]", " ", clean(text).lower())
    return [t for t in TOKEN.findall(text) if len(t) >= 3 and t not in STOPWORDS]


def generic(word: str) -> bool:
    return word in GENERIC or bare(word) in GENERIC


def _shown(word: str) -> bool:
    return word not in PROFANITY and bare(word) not in PROFANITY


def _fold(docs: list[list[str]]) -> list[list[str]]:
    """One form per word: `émergence`/`emergence` -> the most frequent spelling; `jeux` -> `jeu`,
    `games` -> `game` when the singular also occurs."""
    spellings: dict[str, Counter] = {}
    for doc in docs:
        for t in doc:
            spellings.setdefault(bare(t), Counter())[t] += 1
    vocab = set(spellings)
    canon = {}
    for word, forms in spellings.items():
        head = word[:-1] if len(word) > 3 and word[-1] in "sx" and word[:-1] in vocab else word
        best = max(spellings[head].items(), key=lambda kv: (kv[1], kv[0]))[0]
        for form in forms:
            canon[form] = best
    return [[canon[t] for t in doc] for doc in docs]


def keywords(groups: list[list[str]], top: int = KEYWORDS) -> list[list[str]]:
    """c-TF-IDF: each group (a list of note texts) is one class document.

    score(t, c) = tf(t, c) / |c| * log(1 + A / f(t)) * sqrt(share of the class's notes that use t),
    A = mean class size in tokens, f(t) = count over all classes. A word must occur in at least two notes
    of the class when some words do (a word from one long note does not name a theme), and the class must
    use it more than the vault does: its share of the class's notes at least MIN_LIFT times (GENERIC_LIFT
    for generic words) its share of all notes, when some words pass. Swear words are never keywords.
    """
    note_tokens = [[tokens(text) for text in group] for group in groups]
    flat = _fold([t for group in note_tokens for t in group])
    it = iter(flat)
    note_tokens = [[next(it) for _ in group] for group in note_tokens]
    counts = [Counter(t for doc in group for t in doc if _shown(t)) for group in note_tokens]
    doc_freq = [Counter(t for doc in group for t in set(doc)) for group in note_tokens]
    total, all_df = Counter(), Counter()
    for c, df in zip(counts, doc_freq):
        total.update(c)
        all_df.update(df)
    n_notes = sum(len(g) for g in note_tokens)
    sizes = [sum(c.values()) for c in counts]
    mean_size = (sum(sizes) / len(sizes)) if sizes else 0
    out = []
    for group, c, df, size in zip(note_tokens, counts, doc_freq, sizes):
        def lift(t: str) -> float:
            return (df[t] / len(group)) / (all_df[t] / n_notes)

        def ranked(need: int, distinctive: bool) -> list[str]:
            """Without `distinctive`, generic words are left out instead of held to GENERIC_LIFT."""
            scored = [
                (c[t] / size * math.log(1 + mean_size / total[t]) * math.sqrt(df[t] / len(group)), t)
                for t in c if df[t] >= need
                and (lift(t) >= (GENERIC_LIFT if generic(t) else MIN_LIFT) if distinctive else not generic(t))
            ]
            scored.sort(key=lambda x: (-x[0], x[1]))
            return [t for _, t in scored[:top]]
        need = min(2, len(group))
        out.append((ranked(need, True) or ranked(1, True) or ranked(need, False) or ranked(1, False))
                   if size else [])
    return out


# ---------------------------------------------------------------- names

class Labeler(Protocol):
    model: str

    def label(self, keywords: list[str], titles: list[str]) -> str | None: ...


def tidy_label(text: str) -> str | None:
    """First line of a model answer, without quotes, markup or a `Thème :` prefix; None if unusable."""
    line = next((ln for ln in text.strip().splitlines() if ln.strip()), "")
    line = re.sub(r"^\s*(nom du thème|thème|theme name|theme|nom|name)\s*:\s*", "", line, flags=re.I)
    line = line.strip(" \t\"'«»“”*`_.!;:,")
    words = line.split()
    if not 1 <= len(words) <= 6 or len(line) > 48:
        return None
    return line[0].upper() + line[1:]


class OllamaLabeler:
    def __init__(self, client: Ollama | None = None, model: str = LABEL_MODEL, cache_path: Path | None = None,
                 words: Texts = LANGUAGES["en"]):
        self.words = words
        self.client = client or Ollama(timeout=120)
        self.model = model
        self.cache_path = cache_path
        self.cache: dict[str, str] = {}
        self.failed = False
        if cache_path and cache_path.is_file():
            try:
                self.cache = json.loads(cache_path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                self.cache = {}

    def label(self, keywords: list[str], titles: list[str]) -> str | None:
        prompt = self.words.theme_prompt.format(keywords=", ".join(keywords), titles=" ; ".join(titles))
        key = hashlib.sha256(f"{self.model}\0{prompt}".encode()).hexdigest()
        if key in self.cache:
            return self.cache[key]
        if self.failed:
            return None
        try:
            label = tidy_label(self.client.generate(self.model, prompt))
            if not label and titles:
                retry = self.words.theme_prompt_titles.format(titles=" ; ".join(titles))
                label = tidy_label(self.client.generate(self.model, retry))
        except Exception:  # Ollama down or model missing: fall back to keywords
            self.failed = True
            return None
        if label:
            self.cache[key] = label
        return label

    def save(self) -> None:
        if self.cache_path and self.cache:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            self.cache_path.write_text(json.dumps(self.cache, ensure_ascii=False, sort_keys=True, indent=0),
                                       encoding="utf-8")


# ---------------------------------------------------------------- ids

def _number(theme_id: str) -> int:
    m = re.fullmatch(r"t(\d+)", theme_id)
    return int(m[1]) if m else 0


def jaccard(a: set, b: set) -> float:
    return len(a & b) / len(a | b) if a | b else 0.0


def match_ids(groups: list[list[str]], previous: list[dict], reserved: set[str] = frozenset(),
              min_jaccard: float = 0.5) -> list[str]:
    """An id per group: the previous theme it overlaps most (Jaccard >= min_jaccard, one-to-one), else a new one."""
    prev = [(t["id"], set(t.get("notes", []))) for t in previous if t.get("id") != DIVERS]
    pairs = sorted(
        ((jaccard(set(g), notes), -gi, pid) for gi, g in enumerate(groups) for pid, notes in prev),
        reverse=True,
    )
    ids: dict[int, str] = {}
    used: set[str] = set()
    for score, neg_gi, pid in pairs:
        gi = -neg_gi
        if score < min_jaccard:
            break
        if gi not in ids and pid not in used:
            ids[gi] = pid
            used.add(pid)
    taken = [_number(t) for t in [*(p for p, _ in prev), *reserved]]
    nxt = max(taken, default=0) + 1
    out = []
    for gi in range(len(groups)):
        if gi not in ids:
            ids[gi] = f"t{nxt:02d}"
            nxt += 1
        out.append(ids[gi])
    return out


# ---------------------------------------------------------------- themes

def is_research_tag(notes: list[Note]) -> bool:
    """Whether a tag's notes make a research theme: at least MIN_SOLID papers, drafts, references or permanent
    notes, and no fewer of them than personal notes and paperwork."""
    solid = sum(is_research_note(n) and n.kind in SOLID_KINDS for n in notes)
    return solid >= MIN_SOLID and solid >= sum(not is_research_note(n) for n in notes)


def build_from_tags(notes: list[Note], wanted: list[tuple[str, str]]) -> tuple[list[dict], dict[str, str], dict]:
    """Same result as build(), with one theme per (tag, name) of `wanted`, in that order: every note with the tag,
    so a note may be in several themes. A tag without notes yet is an empty theme. Notes with none of the tags are
    in no theme (no Divers). note path -> theme id keeps the first theme of the list. Keywords come from the notes
    a theme shares with no other, when they are at least half of it (and MIN_THEME_SIZE): they set it apart."""
    keys = [{tag_key(t) for t in n.tags} for n in notes]
    groups = [[n for n, k in zip(notes, keys) if tag_key(tag) in k] for tag, _ in wanted]
    theme_of: dict[str, str] = {}
    for (tag, _), group in zip(wanted, groups):
        for n in group:
            theme_of.setdefault(n.path, tag)
    loose = [n for n in notes if n.path not in theme_of]
    shared = Counter(n.path for group in groups for n in group)
    own = [[n for n in group if shared[n.path] == 1] for group in groups]
    telling = [o if len(o) >= max(MIN_THEME_SIZE, len(group) / 2) else group for o, group in zip(own, groups)]
    words = keywords([[n.text for n in group] for group in [*telling, loose]])
    themes = [{
        "id": tag, "tag": tag, "label": name, "proposed": name, "proposed_by": "tag", "named": True,
        "keywords": kw, "notes": sorted(n.path for n in group), "size": len(group),
        "research": is_research_tag(group),
    } for (tag, name), group, kw in zip(wanted, groups, words)]
    return themes, theme_of, {"themes": len(themes), "loose": len(loose)}


def build(notes: list[Note], vectors: np.ndarray, previous: list[dict], names: dict[str, str],
          labeler: Labeler | None, count: int | None = None, min_size: int = MIN_THEME_SIZE,
          outlier_min: float = OUTLIER_MIN, misc: str = "Miscellaneous") -> tuple[list[dict], dict[str, str], dict]:
    """(themes for themes.json, note path -> theme id, stats). Research notes (is_research_note) and the
    others are clustered apart; each theme says whether it is a research theme."""
    research = np.array([is_research_note(n) for n in notes], dtype=bool)
    labels = np.full(len(notes), -1)
    asked, k = None, 0
    for part in (research, ~research):
        idx = np.flatnonzero(part)
        if not len(idx):
            continue
        part_count = None if count is None else max(1, round(count * len(idx) / len(notes)))
        sub, sub_asked = cluster_part(vectors[idx], part_count, min_size, outlier_min)
        if sub_asked is not None:
            asked = (asked or 0) + sub_asked
        labels[idx] = np.where(sub >= 0, sub + k, -1)
        k += len(set(sub.tolist()) - {-1})
    members = [[i for i in range(len(notes)) if labels[i] == c] for c in range(k)]
    # Biggest themes first, so new ids are handed out in a stable, meaningful order.
    members.sort(key=lambda m: (-len(m), notes[m[0]].path))
    divers = [i for i in range(len(notes)) if labels[i] < 0]
    groups = members
    texts = [[notes[i].text for i in m] for m in groups] + ([[notes[i].text for i in divers]] if divers else [])
    words = keywords(texts)
    paths = [[notes[i].path for i in m] for m in groups]
    ids = match_ids(paths, previous, reserved=set(names))
    before = {t["id"]: t for t in previous}

    themes, theme_of = [], {}
    for tid, m, kw, ps in zip(ids, groups, words, paths):
        centroid = vectors[m].mean(axis=0)
        near = sorted(m, key=lambda i: (-float(vectors[i] @ centroid), notes[i].path))[:3]
        old = before.get(tid)
        if old and old.get("proposed") and old.get("proposed_by") not in (None, "keywords"):
            proposed, by = old["proposed"], old["proposed_by"]
        else:
            proposed = labeler.label(kw[:6], [notes[i].title for i in near]) if labeler else None
            by = labeler.model if proposed else "keywords"
            proposed = proposed or ", ".join(kw[:3]) or tid
        themes.append({
            "id": tid, "label": names.get(tid, proposed), "proposed": proposed, "proposed_by": by,
            "named": tid in names, "keywords": kw, "notes": sorted(ps), "size": len(ps),
            "research": bool(research[m[0]]),
        })
        for p in ps:
            theme_of[p] = tid
    if divers:
        ps = sorted(notes[i].path for i in divers)
        themes.append({
            "id": DIVERS, "label": names.get(DIVERS, misc), "proposed": misc, "proposed_by": "rule",
            "named": DIVERS in names, "keywords": words[-1], "notes": ps, "size": len(ps), "research": False,
        })
        for p in ps:
            theme_of[p] = DIVERS
    themes.sort(key=lambda t: _number(t["id"]))
    return themes, theme_of, {"clusters": asked, "themes": k, "divers": len(divers)}
