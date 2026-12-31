"""`hyvault knowledge papers`: recent papers per theme from OpenAlex, minus those the owner already has.

Per research theme: a few OpenAlex searches gather candidates; each candidate's title and abstract is embedded
with the notes' model and ranked by how close it is to the theme (its centroid and its closest note); MMR keeps
the five kept papers apart from each other.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import time
from collections import Counter
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

import httpx
import numpy as np

from .. import core, zotero
from ..core import VaultError
from . import jsonout
from .embed import Cache, Embedder, OllamaEmbedder, embed_notes, unit
from .notes import Note, clean, collect
from .ollama import Ollama
from .themes import DIVERS, LABEL_MODEL, NON_RESEARCH_DIRS, RESEARCH_KINDS

API = "https://api.openalex.org/works"
USER_AGENT = "hyvault"  # generic on purpose: no name, no email
SELECT = ("id,doi,title,display_name,publication_year,publication_date,authorships,primary_location,"
          "cited_by_count,abstract_inverted_index,type")
PER_THEME = 5
PER_PAGE = 25
YEARS = 6
ABSTRACT_CHARS = 600  # kept in papers.json
EMBED_CHARS = 1500  # title + abstract embedded (one chunk, as for notes)
SEEDS_PER_THEME = 5  # literature notes with a DOI whose related and cited works become candidates
SEED_WORKS = 100  # at most this many of those works per theme
CENTRAL_TITLES = 5  # titles given with the theme's name
CENTRAL_NOTES = 3  # notes (title and beginning) given on their own

# Ranking. fit = 0.6 cosine to the theme centroid + 0.4 cosine to the closest note of the theme (bge-m3 puts
# unrelated texts around 0.45); small bonuses for citations and recency; MMR for diversity.
CENTROID_WEIGHT = 0.6
NOTE_WEIGHT = 0.4
FIT_FLOOR = 0.57
CITATION_BONUS = 0.03  # at 500 citations (log scale)
RECENCY_BONUS = 0.02  # this year; 0 at YEARS ago
MMR_LAMBDA = 0.7
CACHE_DAYS = 6  # OpenAlex responses are reused for this long (the papers job runs about weekly)


class OpenAlex:
    """GET with a generic User-Agent, at most 5 requests per second, retries with backoff. Successful
    responses are kept for CACHE_DAYS in `cache_path` (OpenAlex's free daily budget is small and shared by
    everyone on the same IP address). `OPENALEX_API_KEY`, if set, is sent as a Bearer header (never stored)."""

    def __init__(self, client: httpx.Client | None = None, min_interval: float = 0.25, retries: int = 4,
                 timeout: float = 30.0, sleep=time.sleep, cache_path: Path | None = None,
                 today: date | None = None):
        if client is None:
            headers = {"User-Agent": USER_AGENT}
            if key := os.environ.get("OPENALEX_API_KEY"):
                headers["Authorization"] = f"Bearer {key}"
            client = httpx.Client(headers=headers, timeout=timeout, follow_redirects=True)
        self.client = client
        self.min_interval = min_interval
        self.retries = retries
        self.sleep = sleep
        self._last = 0.0
        self.requests = 0
        self.cache_path = cache_path
        self.today = (today or date.today()).isoformat()
        self.cache: dict = {}
        if cache_path:
            old = jsonout.load(cache_path) or {}
            self.cache = {k: v for k, v in old.items() if isinstance(v, dict) and _fresh(v.get("fetched"), self.today)}

    def get(self, url: str, params: dict | None = None) -> dict | None:
        """JSON body, or None on 404."""
        key = json.dumps([url, params or {}], sort_keys=True)
        if key in self.cache:
            return self.cache[key]["body"]
        for attempt in range(self.retries + 1):
            wait = self._last + self.min_interval - time.monotonic()
            if wait > 0:
                self.sleep(wait)
            self._last = time.monotonic()
            self.requests += 1
            try:
                r = self.client.get(url, params=params)
            except httpx.TransportError as e:
                error = f"{type(e).__name__}: {e}"
            else:
                if r.status_code == 404:
                    return None
                if r.status_code < 400:
                    body = r.json()
                    self.cache[key] = {"fetched": self.today, "body": body}
                    return body
                error = f"HTTP {r.status_code}"
                if r.status_code == 429 and _retry_after(r) > 60:  # the daily budget is spent: no point waiting
                    error += f" (budget spent; retry after {_retry_after(r) // 60} min)"
                    break
                if r.status_code not in (429, 500, 502, 503, 504):
                    break
            if attempt < self.retries:
                self.sleep(min(30.0, 2.0 ** attempt))
        raise VaultError(f"OpenAlex request failed ({url}): {error}")

    def save(self) -> None:
        if self.cache_path and self.cache:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            self.cache_path.write_text(json.dumps(self.cache, ensure_ascii=False, separators=(",", ":")),
                                       encoding="utf-8")

    def search(self, query: str, since: date) -> list[dict]:
        params = {
            "search": query,
            "filter": f"from_publication_date:{since.isoformat()},type:article|preprint,language:en",
            "sort": "relevance_score:desc",
            "per-page": PER_PAGE,
            "select": SELECT,
        }
        return (self.get(API, params) or {}).get("results", [])

    def by_doi(self, doi: str) -> dict | None:
        return self.get(f"{API}/doi:{doi}")

    def links(self, doi: str) -> list[str]:
        """Short ids of the works OpenAlex relates to a DOI and of the works it cites."""
        work = self.get(f"{API}/doi:{doi}", {"select": "id,related_works,referenced_works"}) or {}
        return [short_id(w) for w in (work.get("related_works") or []) + (work.get("referenced_works") or [])]

    def by_ids(self, ids: list[str], since: date) -> list[dict]:
        """The works among `ids` (short ids) published since `since`, articles and preprints in English."""
        out = []
        for i in range(0, len(ids), 50):
            params = {
                "filter": f"openalex:{'|'.join(ids[i:i + 50])},from_publication_date:{since.isoformat()},"
                          "type:article|preprint,language:en",
                "per-page": 50,
                "select": SELECT,
            }
            out += (self.get(API, params) or {}).get("results", [])
        return out


def _retry_after(response: httpx.Response) -> int:
    try:
        return int(response.headers.get("retry-after") or 0)
    except ValueError:
        return 0


def _fresh(fetched: str | None, today: str) -> bool:
    try:
        return 0 <= (date.fromisoformat(today) - date.fromisoformat(fetched or "")).days < CACHE_DAYS
    except ValueError:
        return False


def abstract(inverted: dict | None) -> str:
    """Text from OpenAlex's abstract_inverted_index ({word: [positions]})."""
    if not inverted:
        return ""
    slots = {}
    for word, positions in inverted.items():
        for p in positions:
            slots[p] = word
    return " ".join(slots[p] for p in sorted(slots))


def shorten(text: str, limit: int = ABSTRACT_CHARS) -> str:
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    cut = text[: limit - 1].rsplit(" ", 1)[0]
    return cut + "…"


def short_id(openalex_id: str | None) -> str:
    return (openalex_id or "").rsplit("/", 1)[-1]


def paper(work: dict) -> dict:
    """The fields kept in papers.json."""
    doi = zotero.normalise_doi(work.get("doi"))
    location = work.get("primary_location") or {}
    source = location.get("source") or {}
    authors = [((a.get("author") or {}).get("display_name") or "") for a in work.get("authorships") or []]
    return {
        "title": work.get("title") or work.get("display_name") or "",
        "authors": [a for a in authors if a][:3],
        "year": work.get("publication_year"),
        "venue": source.get("display_name"),
        "doi": doi,
        "url": f"https://doi.org/{doi}" if doi else (location.get("landing_page_url") or work.get("id")),
        "cited_by": int(work.get("cited_by_count") or 0),
        "abstract": shorten(abstract(work.get("abstract_inverted_index"))),
        "openalex_id": short_id(work.get("id")),
    }


# ---------------------------------------------------------------- queries

QUERY_PROMPT = (
    "A researcher keeps notes on the theme below. Write an English search query of "
    "2 to 5 words to find recent scientific papers on this theme. Use standard scientific terms. Answer with "
    "the query only, no quotes.\nTheme name: {label}\nKeywords (French or English): {keywords}\n"
    "Some note titles: {titles}"
)
NOTES_PROMPT = (
    "Here are the most typical notes (title, then the beginning of the text; French or English) of one theme "
    "in a researcher's notes. Write an English search query of 2 to 5 words to find "
    "recent scientific papers on the topic these notes share. Use standard scientific terms. Answer with the "
    "query only, no quotes.\n{notes}"
)
QUERY_NOISE = {"recent", "journal", "journals", "article", "articles", "paper", "papers", "scientific", "query"}
NOT_A_QUERY = re.compile(r"\b(?:here (?:is|are)|search quer|i can(?:not|'t|’t)|sorry)\b", re.I)
SNIPPET_CHARS = 200


def tidy_query(text: str) -> str | None:
    """First line of a model answer as a short English query; None if unusable."""
    line = next((ln for ln in text.strip().splitlines() if ln.strip()), "")
    if NOT_A_QUERY.search(line):
        return None
    line = re.sub(r"\b(19|20)\d\d\b", " ", line.strip().strip("\"'`*“”«» "))
    words = [w for w in re.findall(r"[A-Za-z0-9][A-Za-z0-9-]*", line) if w.lower() not in QUERY_NOISE]
    if not 2 <= len(words) <= 6:
        return None
    return " ".join(words)


class Querier:
    """English search queries written by the local label model (cached); None if unavailable."""

    def __init__(self, client: Ollama | None = None, model: str = LABEL_MODEL, cache_path: Path | None = None):
        self.client = client or Ollama(timeout=120)
        self.model = model
        self.cache_path = cache_path
        self.cache: dict[str, str] = (jsonout.load(cache_path) or {}) if cache_path else {}
        self.failed = False

    def ask(self, prompt: str) -> str | None:
        key = hashlib.sha256(f"{self.model}\0{prompt}".encode()).hexdigest()
        if key in self.cache:
            return self.cache[key]
        if self.failed:
            return None
        try:
            answer = tidy_query(self.client.generate(self.model, prompt))
        except Exception:  # Ollama down: keyword queries
            self.failed = True
            return None
        if answer:
            self.cache[key] = answer
        return answer

    def query(self, theme: dict, titles: list[str] = ()) -> str | None:
        """From the theme's name, keywords and a few note titles."""
        return self.ask(QUERY_PROMPT.format(label=theme.get("label", ""),
                                            keywords=", ".join(theme.get("keywords", [])[:8]),
                                            titles="; ".join(titles)))

    def notes_query(self, notes: list[Note]) -> str | None:
        """From the theme's most central notes: titles and the beginning of their text."""
        if not notes:
            return None
        lines = [f"- {n.title}: {shorten(clean(n.body), SNIPPET_CHARS)}".rstrip(": ") for n in notes]
        return self.ask(NOTES_PROMPT.format(notes="\n".join(lines)))

    def save(self) -> None:
        if self.cache_path and self.cache:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            self.cache_path.write_text(json.dumps(self.cache, ensure_ascii=False, sort_keys=True, indent=0),
                                       encoding="utf-8")


def theme_queries(theme: dict, central: list[Note], querier) -> list[str]:
    """Up to three distinct queries: the model's from the theme's name, keywords and central titles; the
    keywords as they are, minus the theme's tag when it is a slug (`kitchen-garden` finds nothing); the model's from
    the most central notes."""
    out = []
    words = [w for w in theme.get("keywords", []) if not ("-" in w and w == theme.get("tag"))]
    keywords = " ".join(words[:4])
    titles = [n.title for n in central]
    for q in (querier.query(theme, titles), keywords, querier.notes_query(central[:CENTRAL_NOTES])):
        q = " ".join((q or "").split())
        if len(q.split()) >= 2 and q.lower() not in {x.lower() for x in out}:
            out.append(q)
    return out


def search(api, query: str, since: date) -> list[dict]:
    """Works for a query; while fewer than PER_THEME come back, drop the last word (down to two)."""
    words = query.split()
    while True:
        works = api.search(" ".join(words), since)
        if len(works) >= PER_THEME or len(words) <= 2:
            return works
        words = words[:-1]


# ---------------------------------------------------------------- themes

def research_notes(theme: dict, kinds: dict[str, str]) -> list[str]:
    """The theme's notes of a research kind (paths)."""
    return [p for p in theme.get("notes", [])
            if kinds.get(p) in RESEARCH_KINDS and not p.startswith(NON_RESEARCH_DIRS)]


def is_research(theme: dict, kinds: dict[str, str]) -> bool:
    """Not Divers, not marked `research: false`, and at least half of its notes are literature, drafts,
    fleeting, reference or permanent."""
    notes = theme.get("notes", [])
    if theme.get("id") == DIVERS or theme.get("research") is False or not notes:
        return False
    return 2 * len(research_notes(theme, kinds)) >= len(notes)


def central(notes: list[Note], note_vectors: np.ndarray, n: int = CENTRAL_TITLES) -> list[Note]:
    """The n notes closest to the centroid, closest first."""
    if not notes:
        return []
    sims = note_vectors @ unit(note_vectors.mean(axis=0))
    order = sorted(range(len(notes)), key=lambda i: (-float(sims[i]), notes[i].path))
    return [notes[i] for i in order[:n]]


# ---------------------------------------------------------------- ranking

def known(p: dict, dois: set[str], titles: set[str], refused: set[str] = frozenset()) -> bool:
    """In Zotero or a literature note, or dismissed in the app (by DOI or OpenAlex id)."""
    return bool((p["doi"] and (p["doi"] in dois or p["doi"] in refused)) or p["openalex_id"].upper() in refused
                or zotero.normalise_title(p["title"]) in titles)


def refused_papers(root: Path) -> set[str]:
    """Papers dismissed in the app (`"papers"` in knowledge/refused.json): normalised DOIs and OpenAlex ids."""
    data = jsonout.load(root / "knowledge" / "refused.json")
    out = set()
    for value in (data.get("papers") or []) if isinstance(data, dict) else []:
        if not isinstance(value, str):
            continue
        ident = short_id(value.strip())
        if re.fullmatch(r"[Ww]\d+", ident):
            out.add(ident.upper())
        elif doi := zotero.normalise_doi(value):
            out.add(doi)
    return out


def candidates(works: list[dict], dois: set[str], titles: set[str],
               refused: set[str] = frozenset()) -> tuple[list[dict], list[str]]:
    """(papers, texts to embed): works with a title and an abstract that the owner does not have and did not
    dismiss, once each."""
    out, texts, seen_ids, seen_titles = [], [], set(), set()
    for work in works:
        p = paper(work)
        norm = zotero.normalise_title(p["title"])
        if not norm or p["openalex_id"] in seen_ids or norm in seen_titles:
            continue
        seen_ids.add(p["openalex_id"])
        seen_titles.add(norm)
        full = " ".join(abstract(work.get("abstract_inverted_index")).split())
        if not full or known(p, dois, titles, refused):
            continue
        out.append(p)
        texts.append(f"{p['title']}\n\n{full}"[:EMBED_CHARS])
    return out, texts


def bonus(cited_by: int, year: int | None, this_year: int) -> float:
    citations = min(1.0, math.log1p(max(cited_by, 0)) / math.log1p(500))
    recency = min(1.0, max(0.0, ((year or this_year - YEARS) - (this_year - YEARS)) / YEARS))
    return CITATION_BONUS * citations + RECENCY_BONUS * recency


def mmr(scores: np.ndarray, vectors: np.ndarray, keep: int, lam: float = MMR_LAMBDA) -> list[int]:
    """Maximal marginal relevance: each pick maximises lam * score - (1 - lam) * max cosine to the picks."""
    chosen: list[int] = []
    left = list(range(len(scores)))
    while left and len(chosen) < keep:
        if chosen:
            redundancy = (vectors[left] @ vectors[chosen].T).max(axis=1)
        else:
            redundancy = np.zeros(len(left))
        values = lam * scores[left] - (1 - lam) * redundancy
        best = left[int(np.argmax(values))]  # first of equals: candidates come sorted
        chosen.append(best)
        left.remove(best)
    return chosen


def rank(papers: list[dict], vectors: np.ndarray, note_vectors: np.ndarray, note_titles: list[str],
         this_year: int, floor: float = FIT_FLOOR, keep: int = PER_THEME, lam: float = MMR_LAMBDA) -> list[dict]:
    """Up to `keep` papers close to the theme's notes and apart from each other, each with `score` and `why`
    (the title of the closest note), best first."""
    if not papers or not len(note_vectors):
        return []
    centroid = unit(note_vectors.mean(axis=0))
    to_notes = vectors @ note_vectors.T
    fit = CENTROID_WEIGHT * (vectors @ centroid) + NOTE_WEIGHT * to_notes.max(axis=1)
    scores = fit + np.array([bonus(p["cited_by"], p["year"], this_year) for p in papers])
    ok = [i for i in range(len(papers)) if fit[i] >= floor]
    ok.sort(key=lambda i: (-float(scores[i]), papers[i]["openalex_id"]))
    out = []
    for j in mmr(scores[ok], vectors[ok], keep, lam):
        i = ok[j]
        out.append({**papers[i], "score": round(float(scores[i]), 3),
                    "why": note_titles[int(to_notes[i].argmax())]})
    return out


def embed_texts(texts: list[str], embedder: Embedder, cache: Cache) -> np.ndarray:
    """Unit vectors, cached by hash of model + text."""
    model = embedder.model
    keys = [Cache.key(model, t) for t in texts]
    todo = {k: t for k, t in zip(keys, texts) if cache.get(k) is None}
    pending = list(todo.items())
    for i in range(0, len(pending), 16):
        batch = pending[i:i + 16]
        for (k, _), v in zip(batch, unit(embedder.embed([t for _, t in batch]))):
            cache.put(k, v.astype(np.float32))
    if not keys:
        return np.zeros((0, 1), dtype=np.float32)
    return np.stack([cache.get(k) for k in keys]).astype(np.float32)


# ---------------------------------------------------------------- run

def literature_dois(root: Path, refs: list | None = None) -> dict[str, str]:
    """Literature note path -> DOI: the note's `doi`, else that of the Zotero item its `zotero` link names."""
    by_link = {r.zotero_link: r.doi for r in refs or [] if r.zotero_link and r.doi}
    out = {}
    for item in core.items(root, "notes/literature"):
        doi = zotero.normalise_doi(str(item.meta.get("doi") or "")) or by_link.get(str(item.meta.get("zotero") or ""))
        if doi:
            out[item.path.relative_to(root).as_posix()] = doi
    return out


def seed_works(api, theme_dois: list[str], since: date, links: dict[str, list[str]]) -> list[dict]:
    """Recent works related to, or cited by, the theme's literature notes (`links` caches OpenAlex's lists)."""
    ids: dict[str, None] = {}
    for doi in theme_dois[:SEEDS_PER_THEME]:
        if doi not in links:
            links[doi] = api.links(doi)
        for w in links[doi]:
            ids.setdefault(w, None)
    return api.by_ids(list(ids)[:SEED_WORKS], since) if ids else []


@dataclass
class Result:
    written: list[Path] = field(default_factory=list)
    stats: dict = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)


def run(root: Path, api: OpenAlex | None = None, zotero_db: Path | None = None, today: date | None = None,
        querier: Querier | None = None, embedder: Embedder | None = None) -> Result:
    from .job import cache_dir

    result = Result()
    themes_file = jsonout.load(root / "knowledge" / "themes.json")
    if not themes_file:
        raise VaultError("no knowledge/themes.json: run `hyvault knowledge` first")
    today = today or core.now(root).date()
    since = today.replace(year=today.year - YEARS) if not (today.month == 2 and today.day == 29) \
        else date(today.year - YEARS, 2, 28)

    copy = zotero.snapshot(root, zotero_db)
    refs = zotero.load(copy) if copy else []
    if copy is None:
        result.warnings.append("no Zotero database found: only literature notes are used to skip known papers")
    note_dois = literature_dois(root, refs)
    dois, titles = set(note_dois.values()), set()
    if refs:
        z_dois, z_titles = zotero.known(refs)
        dois |= z_dois
        titles |= z_titles
    refused = refused_papers(root)

    notes: dict[str, Note] = {n.path: n for n in collect(root)}
    kinds = {p: n.kind for p, n in notes.items()}
    research = [t for t in themes_file.get("themes", []) if is_research(t, kinds)]
    shared = Counter(p for t in research for p in t["notes"])  # themes made from tags overlap

    embedder = embedder or OllamaEmbedder()
    model = embedder.model
    result.warnings += getattr(embedder, "warnings", [])
    slug = model.replace(":", "_").replace("/", "_")
    # The notes' vectors come from `hyvault knowledge`'s cache, read only (that job owns it).
    note_cache = Cache(cache_dir(root) / f"embeddings-{slug}.npz")
    paper_cache = Cache(cache_dir(root) / f"papers-{slug}.npz")

    api = api or OpenAlex(cache_path=cache_dir(root) / "openalex.json", today=today)
    if querier is None:
        querier = Querier(cache_path=cache_dir(root) / "queries.json")
    previous = jsonout.load(root / "knowledge" / "papers.json") or {}
    by_theme, queries, seen, links, failed = {}, {}, 0, {}, False
    for theme in research:
        tid = theme["id"]
        members = [notes[p] for p in research_notes(theme, kinds)]
        note_vectors, _ = embed_notes(members, embedder, note_cache)
        note_titles = [n.title for n in members]
        # Queries start from the notes this theme shares least: two overlapping themes ask different things.
        middle = sorted(central(members, note_vectors, n=len(members)), key=lambda n: shared[n.path])
        asked = theme_queries(theme, middle[:CENTRAL_TITLES], querier)
        if not failed:
            try:
                works = [w for q in asked for w in search(api, q, since)]
                works += seed_works(api, [note_dois[n.path] for n in middle if n.path in note_dois], since, links)
            except VaultError as e:
                failed = True
                result.warnings.append(f"{e}: the last run's suggestions are kept for this theme and the next ones")
        if failed:  # keep what the last run found
            if tid in (previous.get("by_theme") or {}):
                by_theme[tid] = previous["by_theme"][tid]
            if tid in (previous.get("queries") or {}):
                queries[tid] = previous["queries"][tid]
            continue
        queries[theme["id"]] = " ; ".join(asked)
        papers, texts = candidates(works, dois, titles, refused)
        seen += len(papers)
        picked = rank(papers, embed_texts(texts, embedder, paper_cache), note_vectors, note_titles, today.year)
        if picked:
            by_theme[theme["id"]] = picked
    if getattr(querier, "failed", False):
        result.warnings.append("the local model is unavailable: queries use the theme keywords as they are")
    querier.save()
    paper_cache.save()
    if hasattr(api, "save"):
        api.save()

    generated = core.now(root).isoformat(timespec="seconds")
    out = {"generated": generated, "model": model, "queries": queries, "by_theme": by_theme}
    if jsonout.write(root / "knowledge" / "papers.json", out, depth=3):
        result.written.append(root / "knowledge" / "papers.json")
    result.stats = {"themes": len(queries), "papers": sum(len(v) for v in by_theme.values()),
                    "candidates": seen, "seeds": len(links), "requests": api.requests, "known_dois": len(dois),
                    "refused": len(refused)}
    return result
