"""`hyvault init` (a new data repository) and `hyvault setup nightly` (a systemd timer on this computer)."""

from __future__ import annotations

import importlib.util
import os
import re
import shlex
import shutil
import subprocess
import sys
from pathlib import Path

import yaml

from . import core, formats, settings
from .core import VaultError

FOLDERS = ("inbox", "tasks", "projects", "admin", "journal", "watches", "handoff", "briefs", "archive", "knowledge",
           *(f"notes/{d}" for d in core.NOTE_FOLDERS))
UNIT = "hyvault-nightly"


def init(path: Path, **chosen: str) -> Path:
    """Create a vault in an empty or new folder. `chosen`: timezone, language, owner_id, agent_id."""
    root = path.expanduser().resolve()
    if any(core.is_root(p) for p in root.parents):
        raise VaultError("choose a folder outside any other vault")
    if root.exists() and (not root.is_dir() or any(p.name != ".git" for p in root.iterdir())):
        raise VaultError(f"{root} is not empty")
    config = yaml.safe_dump({k: v for k, v in chosen.items() if v}, sort_keys=False)
    created = not root.exists()
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    (root / "config.yaml").write_text(config, encoding="utf-8")
    try:
        found = settings.load(root)
    except VaultError:
        (root / "config.yaml").unlink()
        if created:
            root.rmdir()
        raise
    for folder in FOLDERS:
        (root / folder).mkdir(parents=True)
    (root / ".gitignore").write_text(formats.fill("gitignore", found), encoding="utf-8")
    (root / "AGENTS.md").write_text(formats.fill("AGENTS.md", found), encoding="utf-8")
    formats.sync(root)
    return root


def repo_name(root: Path) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "-", root.name).strip("-.") or "my-private-data"


def last_steps(root: Path) -> list[str]:
    return [
        "Then:",
        f"  hyvault use {shlex.quote(str(root))}        # commands work from any folder",
        "",
        "Last, open your assistant in this folder and tell it:",
        "  Read AGENTS.md, then let's have the first conversation.",
        "Step by step: https://github.com/hyruuk/hyvault/blob/main/docs/start.md",
    ]


def next_steps(root: Path) -> str:
    """What is left to do by hand after `init`, ready to copy: nothing is committed or sent without the owner."""
    folder = shlex.quote(str(root))
    name = shlex.quote(repo_name(root))
    git = f"  git -C {folder}"
    first = [] if (root / ".git").exists() else [f"{git} init -b main"]
    return "\n".join([
        f"{root} is ready. Nothing was committed or sent.",
        "",
        "Next, save it in its own PRIVATE repository. Anyone who can open the repository can read everything in it.",
        "",
        *first,
        f"{git} add .",
        f'{git} commit -m "Start my vault"',
        "",
        "On GitHub, needed for the dashboard and the phone app:",
        f"  gh repo create {name} --private --source {folder} --push",
        "",
        "On another host, such as GitLab: create an empty private repository there, then",
        f"{git} remote add origin ADDRESS",
        f"{git} push -u origin main",
        "",
        "Once it is on GitHub, to have each push checked:",
        f"  hyvault --root {folder} setup github",
        "",
        *last_steps(root),
    ])


def workflow(root: Path) -> Path:
    """The GitHub Action that checks every push, at the version written in .hyvault/version."""
    path = root / ".github" / "workflows" / "hyvault.yml"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(formats.fill("hyvault.yml", settings.load(root)), encoding="utf-8")
    return path


def program() -> str:
    """The installed `hyvault`, not one that a virtual environment would remove."""
    found = shutil.which("hyvault") or sys.argv[0]
    return str(Path(found).absolute())


def nightly_units(root: Path, at: str) -> dict[str, str]:
    if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", at):
        raise VaultError(f"{at!r} is not a time (HH:MM)")
    if any(c in f"{root}{program()}" for c in '"\\\n%$'):
        raise VaultError("the paths of the vault and of hyvault cannot hold quotes, backslashes, % or $")
    return {
        f"{UNIT}.service": f"""[Unit]
Description=hyvault: knowledge files and map
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
ExecStart="{program()}" --root "{root}" nightly
Nice=10
TimeoutStartSec=45min
""",
        f"{UNIT}.timer": f"""[Unit]
Description=Run hyvault every night

[Timer]
OnCalendar=*-*-* {at}:00
Persistent=true
RandomizedDelaySec=5min

[Install]
WantedBy=timers.target
""",
    }


def nightly(root: Path, at: str) -> list[Path]:
    """Write the user units and turn the timer on."""
    units = nightly_units(root, at)
    if not shutil.which("systemctl"):
        raise VaultError("no systemd here: run `hyvault nightly` from cron or your own scheduler")
    if not importlib.util.find_spec("numpy"):
        raise VaultError('this needs the knowledge extra: uv tool install "./cli[knowledge]", from your clone of hyvault')
    folder = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "systemd" / "user"
    folder.mkdir(parents=True, exist_ok=True)
    for name, text in units.items():
        (folder / name).write_text(text, encoding="utf-8")
    for args in (["daemon-reload"], ["enable", "--now", f"{UNIT}.timer"]):
        done = subprocess.run(["systemctl", "--user", *args], capture_output=True, text=True)
        if done.returncode:
            raise VaultError(f"systemctl --user {' '.join(args)} failed: {done.stderr.strip()}")
    return [folder / name for name in units]
