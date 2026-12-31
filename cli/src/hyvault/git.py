"""Commit and push only the files a command wrote."""

from __future__ import annotations

import subprocess
from pathlib import Path

from .core import VaultError


def git(root: Path, *args: str) -> str:
    result = subprocess.run(["git", *args], cwd=root, capture_output=True, text=True)
    if result.returncode != 0:
        name = next((a for a, before in zip(args, ("", *args)) if a != "-c" and before != "-c"), args[0])
        raise VaultError(f"git {name} failed: {(result.stderr or result.stdout).strip()}")
    return result.stdout


def commit(root: Path, paths: list[Path], message: str, push: bool = True) -> None:
    """Commit exactly `paths` (other staged changes stay staged, uncommitted), then pull --rebase and push."""
    rels = [p.relative_to(root).as_posix() for p in paths]
    git(root, "add", "-A", "--", *rels)
    git(root, "commit", "--only", "-m", message, "--", *rels)
    if push:
        try:
            git(root, "pull", "--rebase", "--autostash")
            git(root, "push")
        except VaultError as e:
            raise VaultError(f"committed locally, but not pushed. {e.message}") from None
