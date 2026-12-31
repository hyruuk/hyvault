"""`hyvault nightly`: pull, knowledge files, map, paper suggestions, push. Made for a timer: no terminal, no SSH
agent, and a network that may come back only after the computer wakes up."""

from __future__ import annotations

import re
import shutil
import subprocess
import time
from pathlib import Path
from typing import Callable

from . import core, git
from .core import VaultError

WAIT_TRIES, WAIT_SECONDS = 20, 30  # ten minutes


def remote(root: Path) -> tuple[list[str], str]:
    """(git options, URL): GitHub over HTTPS with gh's credentials when gh is there, else `origin` as it is."""
    url = git.git(root, "remote", "get-url", "origin").strip()
    m = re.fullmatch(r"(?:git@github\.com:|ssh://git@github\.com/|https://github\.com/)([\w.-]+/[\w.-]+?)(?:\.git)?/?", url)
    if m and shutil.which("gh"):
        # The empty value clears any helper set in the git configuration.
        return (["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"],
                f"https://github.com/{m[1]}.git")
    return [], url


def wait(root: Path, options: list[str], url: str, branch: str, sleep: Callable = time.sleep) -> None:
    for attempt in range(WAIT_TRIES):
        done = subprocess.run(["git", *options, "ls-remote", url, f"refs/heads/{branch}"], cwd=root,
                              capture_output=True, text=True)
        if done.returncode == 0:
            return
        if attempt < WAIT_TRIES - 1:
            sleep(WAIT_SECONDS)
    raise VaultError(f"cannot reach {url}: {done.stderr.strip()}")


def run(root: Path, say: Callable[[str], None], sleep: Callable = time.sleep) -> None:
    from . import vaultmap
    from .knowledge import job, papers

    branch = git.git(root, "rev-parse", "--abbrev-ref", "HEAD").strip()
    options, url = remote(root)
    wait(root, options, url, branch, sleep)
    git.git(root, *options, "pull", "--rebase", "--autostash", url, branch)

    result = job.run(root)
    for w in result.warnings:
        say(f"warning: {w}")
    if result.written:
        git.commit(root, result.written, f"{core.me()}: knowledge", push=False)
    say(f"knowledge: {len(result.written)} files updated")

    # These two can be made again at any time: a failure must not block the push.
    def optional(name: str, step: Callable[[], str]) -> None:
        try:
            say(f"{name}: {step()}")
        except Exception as e:
            say(f"warning: {name} failed, going on: {e}")

    def pages() -> str:
        made = vaultmap.run(root)
        vaultmap.commit(root, made, push=False)
        return f"{len(made.written)} pages written, {len(made.removed)} removed"

    def suggestions() -> str:
        found = papers.run(root)
        for w in found.warnings:
            say(f"warning: {w}")
        if found.written:
            git.commit(root, found.written, f"{core.me()}: knowledge papers", push=False)
        return f"{found.stats['papers']} for {found.stats['themes']} themes"

    optional("map", pages)
    # Paper suggestions change slowly: on Sundays, when the themes changed, or when there are none yet.
    themes_changed = any(p.name == "themes.json" for p in result.written)
    if core.now(root).weekday() == 6 or themes_changed or not (root / "knowledge" / "papers.json").is_file():
        optional("papers", suggestions)

    git.git(root, *options, "push", url, f"HEAD:{branch}")
    # Keep the remote branch in step for `git status`: the push just succeeded.
    git.git(root, "update-ref", f"refs/remotes/origin/{branch}", "HEAD")
