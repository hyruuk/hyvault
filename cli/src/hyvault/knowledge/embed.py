"""Note embeddings: chunk long notes, embed with Ollama, cache by content hash, one unit vector per note."""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Protocol

import numpy as np

from ..core import VaultError
from .notes import Note
from .ollama import Ollama

PREFERRED = "bge-m3"  # multilingual (FR + EN), 1024-d
FALLBACK = "nomic-embed-text"
CHUNK_CHARS = 1500
OVERLAP_CHARS = 200
MAX_CHUNKS = 8  # a very long note is represented by its first ~11k characters
BATCH = 16


class Embedder(Protocol):
    @property
    def model(self) -> str: ...

    def embed(self, texts: list[str]) -> np.ndarray: ...


class OllamaEmbedder:
    """bge-m3 through Ollama; nomic-embed-text (with a warning) if bge-m3 is not installed."""

    def __init__(self, client: Ollama | None = None, model: str | None = None):
        self.client = client or Ollama()
        self._model = model
        self.warnings: list[str] = []

    @property
    def model(self) -> str:
        if self._model is None:
            names = self.client.models()
            if names is None:
                # Not reachable: fine as long as every vector is cached; embed() fails otherwise.
                self._model = PREFERRED
            elif PREFERRED in names:
                self._model = PREFERRED
            elif FALLBACK in names:
                self._model = FALLBACK
                self.warnings.append(f"{PREFERRED} is not installed (ollama pull {PREFERRED}): using {FALLBACK}, "
                                     "which is weaker on French")
            else:
                raise VaultError(f"no embedding model in Ollama: run `ollama pull {PREFERRED}`")
        return self._model

    def embed(self, texts: list[str]) -> np.ndarray:
        return np.asarray(self.client.embed(self.model, texts), dtype=np.float32)


def chunks(text: str, size: int = CHUNK_CHARS, overlap: int = OVERLAP_CHARS) -> list[str]:
    """Windows of about `size` characters overlapping by `overlap`, cut at whitespace when possible."""
    text = text.strip()
    if len(text) <= size:
        return [text] if text else [""]
    out, start = [], 0
    while start < len(text):
        end = min(len(text), start + size)
        if end < len(text):
            cut = max(text.rfind("\n", start + size // 2, end), text.rfind(" ", start + size // 2, end))
            if cut > start:
                end = cut
        piece = text[start:end].strip()
        if piece:
            out.append(piece)
        if end >= len(text):
            break
        start = max(end - overlap, start + 1)
    return out


def unit(matrix: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(matrix, axis=-1, keepdims=True)
    return matrix / np.where(norms == 0, 1, norms)


class Cache:
    """Vectors keyed by sha256(model + text), stored in one .npz (keys + matrix)."""

    def __init__(self, path: Path):
        self.path = path
        self.vectors: dict[str, np.ndarray] = {}
        self.used: set[str] = set()
        if path.is_file():
            try:
                with np.load(path, allow_pickle=False) as data:
                    for k, v in zip(data["keys"].tolist(), data["vectors"]):
                        self.vectors[k] = v
            except (OSError, KeyError, ValueError):
                self.vectors = {}  # unreadable cache: start again

    @staticmethod
    def key(model: str, text: str) -> str:
        return hashlib.sha256(f"{model}\0{text}".encode()).hexdigest()

    def get(self, k: str) -> np.ndarray | None:
        v = self.vectors.get(k)
        if v is not None:
            self.used.add(k)
        return v

    def put(self, k: str, v: np.ndarray) -> None:
        self.vectors[k] = v
        self.used.add(k)

    def save(self) -> None:
        """Keep only the vectors used by this run (old versions of notes drop out)."""
        keys = sorted(self.used)
        if not keys:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp.npz")
        np.savez(tmp, keys=np.array(keys), vectors=np.stack([self.vectors[k] for k in keys]).astype(np.float32))
        tmp.replace(self.path)


def embed_notes(notes: list[Note], embedder: Embedder, cache: Cache) -> tuple[np.ndarray, dict]:
    """(N x d matrix of unit vectors, stats). A long note is the normalised mean of its first chunk vectors."""
    model = embedder.model
    per_note = [chunks(n.text)[:MAX_CHUNKS] for n in notes]
    todo: dict[str, str] = {}
    for pieces in per_note:
        for piece in pieces:
            k = Cache.key(model, piece)
            if cache.get(k) is None:
                todo.setdefault(k, piece)
    pending = list(todo.items())
    for i in range(0, len(pending), BATCH):
        batch = pending[i:i + BATCH]
        vectors = unit(embedder.embed([text for _, text in batch]))
        for (k, _), v in zip(batch, vectors):
            cache.put(k, v.astype(np.float32))
    rows = []
    for pieces in per_note:
        vecs = np.stack([cache.get(Cache.key(model, p)) for p in pieces])
        rows.append(unit(vecs.mean(axis=0)))
    matrix = np.stack(rows) if rows else np.zeros((0, 1), dtype=np.float32)
    total = sum(len(p) for p in per_note)
    return matrix.astype(np.float32), {"chunks": total, "embedded": len(pending), "cached": total - len(pending)}
