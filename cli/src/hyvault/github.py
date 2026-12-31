"""`hyvault init --github`: the first commit, a private repository on GitHub and its check."""

from __future__ import annotations

import os
import re
import shlex
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

from . import setup
from .core import VaultError
from .git import git


@dataclass
class Account:
    repo: str
    """owner/name of the repository to create"""
    workflows: bool
    """whether gh may push a GitHub Action"""


def _gh(*args: str, cwd: Path | None = None) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "GH_PROMPT_DISABLED": "1", "GIT_TERMINAL_PROMPT": "0"}
    return subprocess.run(["gh", *args], cwd=cwd, env=env, capture_output=True, text=True)


def _why(result: subprocess.CompletedProcess[str]) -> str:
    return (result.stderr or result.stdout).strip()


def ready(path: Path) -> Account:
    """Everything that can be checked before anything is written, here or on GitHub."""
    root = path.expanduser().resolve()
    if (root / ".git").exists():
        raise VaultError(f"{root} is already a Git repository: run `hyvault init` without --github")
    if not shutil.which("gh"):
        raise VaultError("--github needs the GitHub CLI: https://cli.github.com")
    user = _gh("api", "-i", "user")
    login = re.search(r'"login":\s*"([A-Za-z0-9-]+)"', user.stdout)
    if user.returncode or not login:
        raise VaultError(f"GitHub did not recognise you: run `gh auth login`. {_why(user) if user.returncode else ''}".strip())
    for key in ("user.name", "user.email"):
        if subprocess.run(["git", "config", key], capture_output=True).returncode:
            raise VaultError(f'Git does not know who you are: run `git config --global {key} "…"`')
    repo = f"{login[1]}/{setup.repo_name(root)}"
    known = _gh("api", f"repos/{repo}")
    if known.returncode == 0:
        raise VaultError(f"{repo} already exists on GitHub: choose another folder name")
    if "404" not in known.stderr:
        raise VaultError(f"could not ask GitHub about {repo}: {_why(known)}")
    # GitHub refuses a push that adds an Action when gh lacks this scope. Tokens without scopes do not say.
    scopes = re.search(r"^x-oauth-scopes:(.*)$", user.stdout, re.I | re.M)
    return Account(repo, bool(scopes) and "workflow" in re.split(r"[,\s]+", scopes[1].strip()))


def publish(root: Path, account: Account) -> str:
    """Commit the new vault and push it to a new private repository. Returns what to tell the owner."""
    if account.workflows:
        setup.workflow(root)
    git(root, "init", "-b", "main")
    git(root, "add", ".")
    git(root, "commit", "-m", "Start my vault")
    made = _gh("repo", "create", account.repo, "--private", "--source", str(root), "--push", cwd=root)
    # gh can create the repository and then fail to push: say which
    seen = _gh("api", f"repos/{account.repo}", "--jq", ".private")
    if seen.returncode == 0 and seen.stdout.strip() != "true":
        raise VaultError(f"{account.repo} is NOT private: make it private now in its settings, before adding anything")
    if made.returncode:
        state = (f"{account.repo} exists but is empty: run `git -C {shlex.quote(str(root))} push -u origin main`" if seen.returncode == 0
                 else "no repository was created there")
        raise VaultError(f"{root} is ready and committed, but not on GitHub; {state}. {_why(made)}")
    lines = [f"{root} is ready and saved in {account.repo}, private.", ""]
    lines.append("Each push is checked by a GitHub Action." if account.workflows else
                 "To check each push, allow gh to add a GitHub Action, then add it:\n"
                 "  gh auth refresh -s workflow\n"
                 f"  hyvault --root {shlex.quote(str(root))} setup github")
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_SSH_COMMAND": os.environ.get("GIT_SSH_COMMAND", "ssh -oBatchMode=yes")}
    if subprocess.run(["git", "ls-remote", "origin"], cwd=root, env=env, capture_output=True).returncode:
        lines += ["", "Git cannot reach it on its own yet. Let it use your GitHub sign-in:", "  gh auth setup-git"]
    return "\n".join([*lines, "", *setup.last_steps(root)])
