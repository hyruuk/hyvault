import subprocess

import pytest
from typer.testing import CliRunner

from hyvault import check, core
from hyvault.cli import app
from conftest import put

runner = CliRunner()


def vault_cli(root, *args, ok=True):
    result = runner.invoke(app, ["--root", str(root), *args])
    assert (result.exit_code == 0) == ok, result.output
    return result


def only_file(folder):
    files = [p for p in folder.iterdir() if p.suffix == ".md"]
    assert len(files) == 1, files
    return files[0]


def test_inbox_add_and_list(vault):
    vault_cli(vault, "inbox", "add", "Idée : relire le papier sur le tide", "--hint", "note", "--no-commit")
    path = only_file(vault / "inbox")
    assert path.name == "20261220-0815-idee-relire-le-papier-sur-le.md"
    meta, body = core.parse(path.read_text())
    assert meta == {"type": "capture", "created": "2026-12-20T08:15", "source": "code@testhost", "hint": "note"}
    assert body == "Idée : relire le papier sur le tide\n"
    assert "relire le papier" in vault_cli(vault, "inbox").output


def test_task_add_unique_slug(vault):
    for _ in range(2):
        vault_cli(vault, "task", "add", "Relancer Ada (données)", "--due", "2027-01-10", "--priority", "high", "--no-commit")
    assert sorted(p.name for p in (vault / "tasks").iterdir()) == ["relancer-ada-donnees-2.md", "relancer-ada-donnees.md"]
    meta, _ = core.parse((vault / "tasks" / "relancer-ada-donnees.md").read_text())
    assert meta["status"] == "open" and meta["due"] == "2027-01-10" and meta["priority"] == "high"


def test_task_add_refuses_invalid_and_writes_nothing(vault):
    result = vault_cli(vault, "task", "add", "Bad due", "--due", "10/01/2027", "--no-commit", ok=False)
    assert "expected YYYY-MM-DD" in result.output
    assert list((vault / "tasks").iterdir()) == []


def test_task_add_warns_on_unknown_project(vault):
    result = vault_cli(vault, "task", "add", "X", "--project", "nope", "--no-commit")
    assert "projects/nope.md" in result.output


def test_task_done_plain(vault):
    put(vault, "tasks/t.md", "---\ntype: task\ntitle: T\nstatus: today\npicked: 2026-12-20\ncreated: 2026-12-19\nsource: owner\n---\nCorps\n")
    vault_cli(vault, "task", "done", "t", "--no-commit")
    meta, body = core.parse((vault / "tasks" / "t.md").read_text())
    assert meta["status"] == "done" and meta["done"] == "2026-12-20" and meta["picked"] == "2026-12-20"
    assert body == "Corps\n"


def test_task_done_recurring(vault):
    put(vault, "tasks/r.md", "---\ntype: task\ntitle: R\nstatus: today\nrecurrence: monthly:first-sun\n"
                             "proposed: 2026-12-20\npicked: 2026-12-20\ncreated: 2026-12-01\nsource: owner\n---\n")
    result = vault_cli(vault, "task", "done", "r", "--no-commit")
    assert "2027-01-03" in result.output
    meta, _ = core.parse((vault / "tasks" / "r.md").read_text())
    assert meta == {"type": "task", "title": "R", "status": "scheduled", "recurrence": "monthly:first-sun",
                    "created": "2026-12-01", "source": "owner", "scheduled": "2027-01-03", "done": "2026-12-20"}


def test_task_done_unknown(vault):
    assert "no task" in vault_cli(vault, "task", "done", "nope", "--no-commit", ok=False).output


def test_handoff_send_list_reply(vault):
    vault_cli(vault, "handoff", "send", "--to", "agent", "--subject", "Résultats : prêts", "Le texte.", "--no-commit")
    sent = only_file(vault / "handoff")
    assert sent.name == "20261220-0815-code-to-agent-resultats-prets.md"
    assert core.parse(sent.read_text())[0]["from"] == "code@testhost"

    put(vault, "handoff/20261220-0700-agent-to-code-question.md",
        "---\ntype: handoff\nfrom: agent\nto: code\nsubject: Une question\nstatus: open\ncreated: 2026-12-20T07:00\n---\nQ ?\n")
    listed = vault_cli(vault, "handoff", "list", "--to", "code").output
    assert "Une question" in listed and "Résultats" not in listed

    vault_cli(vault, "handoff", "reply", "20261220-0700-agent-to-code-question", "Réponse.", "--no-commit")
    original = core.parse((vault / "handoff" / "20261220-0700-agent-to-code-question.md").read_text())[0]
    assert original["status"] == "done"
    reply = vault / "handoff" / "20261220-0815-code-to-agent-une-question.md"
    meta, body = core.parse(reply.read_text())
    assert meta["reply_to"] == "20261220-0700-agent-to-code-question" and meta["to"] == "agent"
    assert meta["subject"] == "Re: Une question" and body == "Réponse.\n"
    assert "Aucun message" in vault_cli(vault, "handoff", "list", "--to", "code").output


def test_note_add(vault):
    vault_cli(vault, "note", "add", "--kind", "fleeting", "Le tide comme état", "Texte.", "--no-commit")
    path = vault / "notes" / "fleeting" / "Le tide comme état.md"
    meta, _ = core.parse(path.read_text())
    assert meta["id"] == "20261220081530" and meta["kind"] == "fleeting"
    vault_cli(vault, "note", "add", "--kind", "draft", "Plan", "--no-commit")
    assert (vault / "notes" / "drafts" / "Plan.md").is_file()
    assert "titles avoid" in vault_cli(vault, "note", "add", "Pourquoi ?", "--no-commit", ok=False).output
    vault_cli(vault, "note", "add", "--kind", "permanent", "X", "--no-commit", ok=False)
    assert not (vault / "notes" / "permanent" / "X.md").exists()


def test_today(vault):
    put(vault, "briefs/20261219-morning.md", "---\ntype: brief\nkind: morning\ndate: 2026-12-19\ncreated: 2026-12-19T07:00\nsource: agent\n---\n")
    put(vault, "briefs/20261220-morning.md", "---\ntype: brief\nkind: morning\ndate: 2026-12-20\ncreated: 2026-12-20T07:00\nsource: agent\n---\n# Dimanche calme\n")
    put(vault, "tasks/a.md", "---\ntype: task\ntitle: Tâche du jour\nstatus: today\ncreated: 2026-12-19\nsource: owner\n---\n")
    put(vault, "tasks/b.md", "---\ntype: task\ntitle: Proposée\nstatus: open\nproposed: 2026-12-20\ncreated: 2026-12-19\nsource: owner\n---\n")
    put(vault, "tasks/c.md", "---\ntype: task\ntitle: Ancienne proposition\nstatus: open\nproposed: 2026-12-19\ncreated: 2026-12-19\nsource: owner\n---\n")
    put(vault, "handoff/20261220-0705-agent-to-owner-brief.md",
        "---\ntype: handoff\nfrom: agent\nto: owner\nsubject: Brief prêt\nstatus: open\ncreated: 2026-12-20T07:05\n---\n")
    put(vault, "handoff/20261220-0706-owner-to-agent-x.md",
        "---\ntype: handoff\nfrom: owner\nto: agent\nsubject: Pour l'assistant\nstatus: open\ncreated: 2026-12-20T07:06\n---\n")
    out = vault_cli(vault, "today").output
    assert "dimanche 20 décembre 2026" in out
    assert "Dimanche calme (briefs/20261220-morning.md)" in out
    assert "Tâche du jour" in out and "Proposée" in out and "Brief prêt" in out
    assert "Ancienne proposition" not in out and "Pour l'assistant" not in out


def test_every_command_output_passes_check(vault):
    put(vault, "handoff/20261220-0700-agent-to-code-q.md",
        "---\ntype: handoff\nfrom: agent\nto: code\nsubject: Q\nstatus: open\ncreated: 2026-12-20T07:00\n---\n")
    vault_cli(vault, "inbox", "add", "x", "--no-commit")
    vault_cli(vault, "task", "add", "x", "--no-commit")
    vault_cli(vault, "handoff", "send", "--to", "owner", "--subject", "s", "t", "--no-commit")
    vault_cli(vault, "handoff", "reply", "20261220-0700-agent-to-code-q", "r", "--no-commit")
    vault_cli(vault, "note", "add", "--kind", "personal", "Recette", "--no-commit")
    assert check.run(vault).issues == []


def test_question_with_choices(vault):
    put(vault, "tasks/order-seeds.md", "---\ntype: task\ntitle: Order seeds\nstatus: open\ncreated: 2026-12-20\nsource: agent\n---\n")
    args = ["handoff", "send", "--to", "owner", "--subject", "Keep it?", "t", "--no-commit", "--about", "tasks/order-seeds.md"]
    vault_cli(vault, *args, "--choice", "Keep", "--choice", "Drop")
    meta = core.parse(only_file(vault / "handoff").read_text())[0]
    assert meta["choices"] == ["Keep", "Drop"] and meta["about"] == ["tasks/order-seeds.md"]
    assert check.run(vault).issues == []


def git(root, *args):
    return subprocess.run(["git", *args], cwd=root, check=True, capture_output=True, text=True).stdout


@pytest.fixture
def git_vault(vault):
    git(vault, "init", "-q")
    git(vault, "config", "user.email", "test@example.org")
    git(vault, "config", "user.name", "Test")
    git(vault, "add", "-A")
    git(vault, "commit", "-qm", "init", "--allow-empty")
    return vault


def test_commit_only_written_paths(git_vault):
    put(git_vault, "tasks/unrelated.md", "---\ntype: task\ntitle: U\nstatus: open\ncreated: 2026-12-20\nsource: owner\n---\n")
    git(git_vault, "add", "tasks/unrelated.md")
    vault_cli(git_vault, "inbox", "add", "Capture commitée", "--no-push")
    assert git(git_vault, "log", "-1", "--format=%s") == 'code@testhost: capture "Capture commitée"\n'
    assert git(git_vault, "show", "--name-only", "--format=", "HEAD").split() == ["inbox/20261220-0815-capture-commitee.md"]
    assert git(git_vault, "diff", "--cached", "--name-only").split() == ["tasks/unrelated.md"]  # still staged


def test_push_failure_is_reported(git_vault):
    result = vault_cli(git_vault, "task", "add", "Sans remote", ok=False)
    assert "committed locally, but not pushed" in result.output
    assert "add task" in git(git_vault, "log", "-1", "--format=%s")


def task(vault, slug, status="open", **fields):
    extra = "".join(f"{k}: {v}\n" for k, v in fields.items())
    put(vault, f"tasks/{slug}.md",
        f"---\ntype: task\ntitle: {slug}\nstatus: {status}\n{extra}created: 2026-12-19\nsource: owner\n---\n")


def section(out, label):
    return out.split(f"{label} :")[1].split("\n\n")[0]


def test_pinned_tasks_are_todays_until_done(vault):
    task(vault, "a-picked", "today")
    task(vault, "pin-open", pinned="true", proposed="2026-12-20")
    task(vault, "pin-waiting", "waiting", pinned="true")
    task(vault, "pin-later", "scheduled", pinned="true", scheduled="2026-12-21")
    task(vault, "pin-back", "scheduled", pinned="true", scheduled="2026-12-20")
    task(vault, "pin-dropped", "dropped", pinned="true")
    out = vault_cli(vault, "today").output
    mine = section(out, "Pour aujourd'hui")
    assert all(s in mine for s in ("[a-picked]", "[pin-open]", "[pin-waiting]", "[pin-back]"))
    assert "pin-later" not in out and "pin-dropped" not in out
    assert mine.index("[pin-open]") < mine.index("[a-picked]")
    assert "pin-open" not in section(out, "Proposées pour aujourd'hui")
    vault_cli(vault, "task", "done", "pin-open", "--no-commit")
    meta, _ = core.parse((vault / "tasks/pin-open.md").read_text())
    assert meta["status"] == "done" and "pinned" not in meta


@pytest.mark.parametrize("first,locked", [
    ({"status": "open"}, True), ({"status": "waiting"}, True), ({"status": "done"}, False),
    ({"status": "dropped"}, False), (None, False), ({"status": "open", "after": "step"}, False),
    ({"status": "scheduled", "recurrence": "daily", "done": "2026-12-19", "scheduled": "2026-12-21"}, False),
])
def test_locked_step_is_not_proposed(vault, first, locked):
    if first:
        task(vault, "first", **first)
    task(vault, "step", after="first", proposed="2026-12-20")
    out = section(vault_cli(vault, "today").output, "Proposées pour aujourd'hui")
    assert ("[step]" not in out) == locked


def test_new_fields_are_checked(vault):
    task(vault, "bad-pin", pinned="maybe")
    task(vault, "bad-after", after="Not A Slug")
    text = check.run(vault, ["tasks/bad-pin.md", "tasks/bad-after.md"]).text()
    assert "pinned" in text and "after" in text
