"""Settings, formats and rules, a new vault, the nightly job."""

import json
import re
import subprocess
from datetime import date, timedelta
from pathlib import Path

import pytest
from typer.testing import CliRunner

from hyvault import __version__, check, core, formats, nightly, settings, setup, texts
from hyvault.cli import app
from conftest import put

REPO = Path(__file__).resolve().parents[2]


def cli(*args, ok=True):
    result = CliRunner().invoke(app, [str(a) for a in args])
    assert (result.exit_code == 0) == ok, result.output
    return result.output


def git(root, *args):
    return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.org", *args], cwd=root,
                          check=True, capture_output=True, text=True).stdout


# ---------------------------------------------------------------- settings

def test_defaults_and_order(tmp_path):
    assert settings.load(tmp_path) == settings.Settings()
    put(tmp_path, ".hyvault/install.json", '{"timezone": "Asia/Tokyo", "owner_id": "ada", "agent_id": "robin"}')
    put(tmp_path, "config.yaml", "timezone: Europe/Paris\nmap: {lists: notes/personal/listes}\n")
    found = settings.load(tmp_path)
    assert (found.timezone, found.owner, found.agent) == ("Europe/Paris", "ada", "robin")
    assert found.lists_dir == "notes/personal/listes/" and "robin" in found.parties


@pytest.mark.parametrize("text", [
    "timezone: Mars/Base", "language: xx", "owner_id: code", "owner_id: 'A b'", "agent_id: owner", "- a", "a: [",
    "map: 3", "map: {lists: ../out}", "knowledge: {ignore_lines: ['(']}"])
def test_wrong_settings_are_explained(tmp_path, text):
    put(tmp_path, "config.yaml", text)
    with pytest.raises(core.VaultError):
        settings.load(tmp_path)


def test_languages_have_the_same_texts():
    def shape(value):
        return {k: shape(v) for k, v in value.items()} if isinstance(value, dict) else \
            (len(value) if isinstance(value, tuple) else sorted(re.findall(r"{\w+}", value)))

    assert shape(texts.EN) == shape(texts.FR)


# ---------------------------------------------------------------- formats and rules

def test_role_names_reach_formats_file_names_and_rules(vault):
    put(vault, "config.yaml", "owner_id: ada\nagent_id: robin-2\n")
    formats.sync(vault)
    rules = (vault / ".hyvault/rules.md").read_text()
    assert "to: ada" in rules and "`robin-2`" in rules and "{{" not in rules
    assert "(ada|robin-2|" in (vault / ".hyvault/schemas/handoff.schema.json").read_text()
    message = "---\ntype: handoff\nfrom: {}\nto: ada\nsubject: s\nstatus: open\ncreated: 2026-12-20\n---\n"
    put(vault, "handoff/20261220-0800-robin-2-to-ada-x.md", message.format("robin-2"))
    assert check.run(vault).issues == []
    put(vault, "handoff/20261220-0800-agent-to-ada-x.md", message.format("agent"))
    assert {i.rule for i in check.run(vault).issues} == {"filename", "schema"}


def test_the_examples_of_the_rules_pass_the_check(vault):
    rules = formats.fill("rules.md", settings.load(vault))
    examples = [e for e in re.findall(r"```markdown\n(.*?)```", rules, re.S)]
    names = {"task": "tasks/order-the-seeds.md", "capture": "inbox/20300514-0815-seeds.md", "note": "notes/fleeting/Bees.md",
             "project": "projects/garden.md", "journal": "journal/2030/2030-05-14.md", "watch": "watches/seeds.md",
             "handoff": "handoff/20300514-0905-agent-to-owner-seeds.md"}
    seen = set()
    for text in examples:
        meta, _ = core.parse(text)
        put(vault, names.get(meta["type"]) or f"briefs/20300514-{meta['kind']}.md", text)
        seen.add(meta["type"])
    assert seen == set(formats.TYPES) and check.run(vault).issues == []


def test_skills_are_complete_and_reach_the_vault(vault):
    put(vault, "config.yaml", "owner_id: ada\nagent_id: robin-2\n")
    formats.sync(vault)
    folder, source = vault / ".hyvault/skills", REPO / "cli/src/hyvault/files/skills"
    names = sorted(formats.SKILLS)
    assert names == sorted(p.name for p in source.iterdir()) == sorted(p.name for p in folder.iterdir())
    rules = (vault / ".hyvault/rules.md").read_text()
    for name in names:
        text = (folder / name / "SKILL.md").read_text()
        meta, body = core.parse(text)
        assert meta["name"] == name and set(meta) == {"name", "description"} and len(meta["description"]) <= 1024
        assert f"(skills/{name}/SKILL.md)" in rules and "{{" not in text and "AGENTS.md" in body
        assert set(re.findall(r"(?:skills?|with) `([a-z]+-[a-z-]+)`", body)) <= set(names)
    put(vault, "skills/plan-my-class/SKILL.md", "---\nname: plan-my-class\n---\nOne of the owner's own.\n")
    assert check.run(vault).issues == []


def test_the_vault_of_the_demo_passes_the_check(tmp_path):
    """app/demo/vault.txt, with its dates as app/src/demo/vault.ts writes them."""
    root = setup.init(tmp_path / "vault")
    forms = {None: "%Y-%m-%d", "file": "%Y%m%d", "year": "%Y"}
    today = date.today()
    text = (REPO / "app/demo/vault.txt").read_text().replace("{{zone}}", "UTC")
    text = re.sub(r"{{([+-]?\d+)(?: (file|year))?}}", lambda m: (today + timedelta(int(m[1]))).strftime(forms[m[2]]), text)
    for block in re.split(r"^=== ", text, flags=re.M)[1:]:
        path, content = block.split("\n", 1)
        put(root, path, content)
    assert check.run(root).issues == []


def test_every_format_has_its_type():
    for kind in formats.TYPES:
        schema = formats.validator(kind, "owner", "agent").schema
        assert schema["title"] == kind and schema["properties"]["type"] == {"const": kind}


def test_sync_updates_and_check_tells(vault):
    assert formats.sync(vault) == [] or formats.sync(vault) == []
    put(vault, ".hyvault/version", "0.0.1\n")
    assert [i.rule for i in check.run(vault).issues] == ["version"]
    assert "1 files updated" in cli("--root", vault, "sync", "--no-commit")
    assert check.run(vault).issues == []


def test_the_heading_of_links_follows_the_language(vault):
    text = lambda: (vault / ".hyvault/skills/link-notes/SKILL.md").read_text()
    formats.sync(vault)
    assert "under `## Liens`" in text()
    put(vault, "config.yaml", "language: en\n")
    formats.sync(vault)
    assert "under `## Links`" in text()


def test_an_older_format_is_converted_once(vault, monkeypatch):
    """No format needed this yet: the way it will work is kept by a made-up format 2."""
    path = put(vault, "tasks/seeds.md", "---\ntype: task\ntitle: Seeds\nstatus: todo\ncreated: 2030-05-14\nsource: owner\n---\n")

    def convert(root):
        path.write_text(path.read_text().replace("status: todo", "status: open"))
        return [path]

    formats.sync(vault)
    assert (vault / ".hyvault/format").read_text() == "1\n"
    monkeypatch.setattr(formats, "FORMAT", 2)
    monkeypatch.setattr(formats, "CONVERSIONS", {1: convert})
    assert "run `hyvault sync`" in cli("--root", vault, "check", ok=False)
    assert "2 files updated" in cli("--root", vault, "sync", "--no-commit")
    assert "status: open" in path.read_text() and (vault / ".hyvault/format").read_text() == "2\n"
    assert formats.sync(vault) == []
    monkeypatch.setattr(formats, "FORMAT", 1)
    for command in ("check", "sync"):
        assert "update hyvault" in cli("--root", vault, command, ok=False)


@pytest.mark.parametrize("kind", formats.TYPES)
def test_format_1_stays_readable(kind):
    """tests/format-1 holds the formats as first promised: a file valid then must stay valid. Never edit it."""
    then = json.loads((Path(__file__).parent / "format-1" / f"{kind}.schema.json").read_text())
    now = json.loads(formats.schema(kind, "owner", "agent"))
    assert set(now["required"]) <= set(then["required"]) and now["additionalProperties"] is True
    assert set(then["properties"]) <= set(now["properties"])
    for name, old in then["properties"].items():
        new = now["properties"][name]
        if "enum" in old:
            assert set(old["enum"]) <= set(new["enum"]), name
        ignored = ("description", "enum")
        assert {k: v for k, v in new.items() if k not in ignored} == {k: v for k, v in old.items() if k not in ignored}, name


# ---------------------------------------------------------------- a new vault

def test_init(tmp_path):
    root = tmp_path / "data"
    cli("init", root, "--timezone", "Europe/Paris", "--language", "fr", "--agent", "robin")
    assert "OK (0 items" in cli("--root", root, "check")
    assert settings.load(root).agent == "robin" and ".cache/" in (root / ".gitignore").read_text()
    assert "Aujourd'hui" in cli("--root", root, "today")
    cli("init", root, ok=False)  # never on top of anything
    cli("init", root / "notes" / "inner", ok=False)
    cli("init", tmp_path / "bad", "--timezone", "Nowhere", ok=False)
    assert not (tmp_path / "bad").exists()


def test_init_prints_commands_that_work_as_they_are(tmp_path, monkeypatch):
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(put(tmp_path, "gitconfig", "[user]\nname = t\nemail = t@example.org\n")))
    root = tmp_path / "my data"  # a space must survive the copy
    out = CliRunner().invoke(app, ["init", str(root)]).output
    assert "PRIVATE" in out and "gh repo create my-data --private" in out and "GitLab" in out
    steps = out.split("On GitHub")[0]
    for line in re.findall(r"^  (git .+)$", steps, re.M):
        subprocess.run(["sh", "-c", line], check=True, capture_output=True)
    log = subprocess.run(["git", "-C", root, "log", "--format=%s", "main"], check=True, capture_output=True, text=True)
    assert log.stdout == "Start my vault\n"
    assert " init -b main" not in setup.next_steps(root)


def test_github_check(vault):
    cli("--root", vault, "setup", "github", "--no-commit")
    text = (vault / ".github/workflows/hyvault.yml").read_text()
    assert "hyvault check --handoff" in text and "{{version}}" not in text


def test_nightly_units(vault):
    out = cli("--root", vault, "setup", "nightly", "--print", "--at", "04:15")
    assert "OnCalendar=*-*-* 04:15:00" in out and f'--root "{vault}" nightly' in out
    cli("--root", vault, "setup", "nightly", "--print", "--at", "25:00", ok=False)


def test_nightly_asks_for_what_it_needs_before_it_is_set_up(vault, monkeypatch):
    monkeypatch.setattr(setup.shutil, "which", lambda name: name)
    monkeypatch.setattr(setup.importlib.util, "find_spec", lambda name: None)
    with pytest.raises(core.VaultError, match="knowledge extra"):
        setup.nightly(vault, "03:30")


# ---------------------------------------------------------------- nightly

def test_nightly_pulls_then_pushes_even_if_a_step_fails(vault, tmp_path, monkeypatch):
    from hyvault import vaultmap
    from hyvault.knowledge import job, papers

    git(tmp_path, "init", "-q", "--bare", "-b", "main", "remote.git")
    git(vault, "init", "-q", "-b", "main")
    for key, value in (("user.name", "t"), ("user.email", "t@example.org"), ("commit.gpgsign", "false")):
        git(vault, "config", key, value)
    git(vault, "remote", "add", "origin", str(tmp_path / "remote.git"))
    git(vault, "add", "-A")
    git(vault, "commit", "-qm", "start")
    git(vault, "push", "-q", "origin", "main")

    def knowledge(root):
        return job.Result(written=[put(root, "knowledge/themes.json", "{}")])

    def broken(root):
        raise RuntimeError("no network")

    monkeypatch.setattr(job, "run", knowledge)
    monkeypatch.setattr(papers, "run", broken)
    said = []
    nightly.run(vault, said.append)
    assert any("papers failed" in s for s in said) and any(s.startswith("map:") for s in said)
    subjects = git(tmp_path / "remote.git", "log", "--format=%s", "main").splitlines()
    assert subjects == ["code@testhost: map", "code@testhost: knowledge", "start"]
    assert git(vault, "status", "--porcelain") == "" and vaultmap.HOME in git(vault, "ls-files")


def test_nightly_waits_for_the_network(vault):
    slept = []
    git(vault, "init", "-q", "-b", "main")
    with pytest.raises(core.VaultError):
        nightly.wait(vault, [], str(vault / "nowhere"), "main", slept.append)
    assert len(slept) == nightly.WAIT_TRIES - 1


@pytest.mark.parametrize("url", ["git@github.com:ada/data.git", "https://github.com/ada/data", "ssh://git@github.com/ada/data.git"])
def test_nightly_uses_https_and_gh(vault, monkeypatch, url):
    git(vault, "init", "-q", "-b", "main")
    git(vault, "remote", "add", "origin", url)
    monkeypatch.setattr(nightly.shutil, "which", lambda name: "/usr/bin/" + name)
    assert nightly.remote(vault)[1] == "https://github.com/ada/data.git"
    monkeypatch.setattr(nightly.shutil, "which", lambda name: None)
    assert nightly.remote(vault) == ([], url)


# ---------------------------------------------------------------- packaging

def test_light_install_needs_no_science_library():
    code = ("import sys; sys.modules.update(numpy=None, sklearn=None, httpx=None);"
            "from hyvault import cli, vaultmap, lit, nightly, setup")
    subprocess.run([__import__("sys").executable, "-c", code], check=True)


def test_version_is_the_repository_version():
    assert f'"version": "{__version__}"' in (REPO / "app/package.json").read_text()
