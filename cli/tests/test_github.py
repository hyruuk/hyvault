"""`hyvault init --github` against a fake `gh` that pushes to a local bare repository."""

import os
import subprocess

import pytest
from typer.testing import CliRunner

from hyvault import check
from hyvault.cli import app
from conftest import put

GH = """#!/bin/sh
echo "$@" >> "$FAKE/calls"
case "$1 $2" in
  "api -i") [ -e "$FAKE/signed-out" ] && { echo "gh auth login" >&2; exit 4; }
    printf 'HTTP/2.0 200 OK\\r\\nX-Oauth-Scopes: %s\\r\\n\\r\\n{"login":"someone"}' "$SCOPES" ;;
  "api repos/"*)
    [ -e "$FAKE/offline" ] && { echo "error connecting" >&2; exit 1; }
    [ -d "$FAKE/remote.git" ] || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }
    [ -e "$FAKE/public" ] && echo false || echo true ;;
  "repo create")
    [ -e "$FAKE/no-create" ] && { echo "name taken" >&2; exit 1; }
    git init -q --bare -b main "$FAKE/remote.git"; git -C "$6" remote add origin "$FAKE/remote.git"
    [ -e "$FAKE/no-push" ] && { echo "push refused" >&2; exit 1; }
    git -C "$6" push -q -u origin main ;;
esac
"""


@pytest.fixture
def fake(tmp_path, monkeypatch):
    folder = tmp_path / "fake"
    put(folder, "bin/gh", GH).chmod(0o755)
    monkeypatch.setenv("FAKE", str(folder))
    monkeypatch.setenv("SCOPES", "repo, workflow")
    monkeypatch.setenv("PATH", f"{folder / 'bin'}:{os.environ['PATH']}")
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "config"))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(put(folder, "gitconfig", "[user]\nname = t\nemail = t@example.org\n")))
    return folder


def init(root):
    return CliRunner().invoke(app, ["init", str(root), "--github"])


def pushed(fake) -> list[str]:
    return subprocess.run(["git", "-C", fake / "remote.git", "ls-tree", "-r", "--name-only", "main"],
                          check=True, capture_output=True, text=True).stdout.split()


def test_saves_in_a_private_repository_with_its_check(fake, tmp_path):
    root = tmp_path / "my data"
    result = init(root)
    assert result.exit_code == 0, result.output
    assert f"repo create someone/my-data --private --source {root} --push" in (fake / "calls").read_text()
    assert {"AGENTS.md", "config.yaml", ".hyvault/rules.md", ".github/workflows/hyvault.yml"} <= set(pushed(fake))
    assert "someone/my-data, private" in result.output and "auth" not in result.output
    assert subprocess.run(["git", "-C", root, "status", "--porcelain"], capture_output=True, text=True).stdout == ""
    assert check.run(root).issues == []


@pytest.mark.parametrize("scopes", ["repo", ""])
def test_leaves_the_check_out_when_gh_may_not_add_it(fake, tmp_path, monkeypatch, scopes):
    monkeypatch.setenv("SCOPES", scopes)
    result = init(tmp_path / "data")
    assert result.exit_code == 0 and "gh auth refresh -s workflow" in result.output
    assert not any(p.startswith(".github") for p in pushed(fake))


@pytest.mark.parametrize("problem, says", [("signed-out", "gh auth login"), ("offline", "could not ask GitHub"), ("remote.git", "already exists")])
def test_writes_nothing_when_github_is_not_ready(fake, tmp_path, problem, says):
    (fake / problem).mkdir()
    result = init(tmp_path / "data")
    assert result.exit_code == 1 and says in result.output
    assert not (tmp_path / "data").exists() and "repo create" not in (fake / "calls").read_text()


def test_writes_nothing_without_a_git_name_or_in_a_repository(fake, tmp_path):
    (tmp_path / "data" / ".git").mkdir(parents=True)
    assert "already a Git repository" in init(tmp_path / "data").output
    put(fake, "gitconfig", "[user]\nname = t\n")
    assert "user.email" in init(tmp_path / "other").output
    assert not (tmp_path / "other").exists() and not (fake / "remote.git").exists()


@pytest.mark.parametrize("problem, says", [("no-create", "no repository was created"), ("no-push", "exists but is empty"), ("public", "NOT private")])
def test_says_where_it_stopped(fake, tmp_path, problem, says):
    (fake / problem).mkdir()
    result = init(tmp_path / "data")
    assert result.exit_code == 1 and says in " ".join(result.output.split())
    assert (tmp_path / "data" / "AGENTS.md").is_file()
