from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from hyvault import core, setup

NOW = datetime(2026, 12, 20, 8, 15, 30, tzinfo=ZoneInfo("Europe/Paris"))
CONFIG = """timezone: Europe/Paris
language: fr
map:
  not_drawn: [notes/personal/people]
knowledge:
  ignore_lines: ['📎.*', '#{1,6} (?:Summary|Transcript)']
"""


@pytest.fixture
def vault(tmp_path, monkeypatch) -> Path:
    """An empty vault in French at a fixed time, not a git repository."""
    monkeypatch.setattr(core, "now", lambda root=None: NOW)
    monkeypatch.setenv("HYVAULT_HOST", "testhost")
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "config"))
    monkeypatch.delenv("HYVAULT_ROOT", raising=False)
    root = setup.init(tmp_path / "vault")
    put(root, "config.yaml", CONFIG)
    return root


def put(root: Path, rel: str, text: str) -> Path:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return path
