"""Minimal client for the local Ollama HTTP API (embeddings and short generations)."""

from __future__ import annotations

import os

import httpx

from ..core import VaultError


def base_url() -> str:
    host = os.environ.get("OLLAMA_HOST") or "http://localhost:11434"
    if not host.startswith("http"):
        host = "http://" + host
    return host.rstrip("/")


class Ollama:
    def __init__(self, url: str | None = None, timeout: float = 300.0):
        self.url = url or base_url()
        self.timeout = timeout

    def models(self) -> list[str] | None:
        """Installed model names (`bge-m3:latest` and `bge-m3`), or None if Ollama is not reachable."""
        try:
            r = httpx.get(f"{self.url}/api/tags", timeout=5)
            r.raise_for_status()
        except httpx.HTTPError:
            return None
        names = set()
        for m in r.json().get("models", []):
            name = m.get("name") or m.get("model") or ""
            names.add(name)
            names.add(name.removesuffix(":latest"))
        return sorted(names)

    def embed(self, model: str, texts: list[str]) -> list[list[float]]:
        try:
            r = httpx.post(f"{self.url}/api/embed", json={"model": model, "input": texts}, timeout=self.timeout)
            r.raise_for_status()
        except httpx.HTTPError as e:
            raise VaultError(f"Ollama embedding failed ({self.url}, model {model}): {e}") from None
        vectors = r.json().get("embeddings") or []
        if len(vectors) != len(texts):
            raise VaultError(f"Ollama returned {len(vectors)} embeddings for {len(texts)} texts")
        return vectors

    def generate(self, model: str, prompt: str) -> str:
        r = httpx.post(
            f"{self.url}/api/generate",
            json={"model": model, "prompt": prompt, "stream": False,
                  "options": {"temperature": 0, "seed": 0, "num_predict": 24}},
            timeout=self.timeout,
        )
        r.raise_for_status()
        return r.json().get("response", "")
