import pytest

from hyvault import check
from conftest import put

TASK = "---\ntype: task\ntitle: T\nstatus: open\ncreated: 2026-12-20T08:15\nsource: agent\n---\nBody\n"
NOTE = "---\ntype: note\nkind: {kind}\nid: \"20261220081500\"\ncreated: 2026-12-20T08:15\nsource: agent\n---\nTexte\n"


def problems(root, rel=None):
    report = check.run(root, [rel] if rel else None)
    return [(i.level, i.rule, i.line, i.message) for i in report.issues]


def only(root, rel):
    found = problems(root, rel)
    assert len(found) == 1, found
    return found[0]


def test_valid_files_pass(vault):
    put(vault, "tasks/t.md", TASK)
    put(vault, "notes/personal/cuisine/Tarte au citron.md", NOTE.format(kind="personal"))
    put(vault, "notes/drafts/Plan du papier.md", NOTE.format(kind="draft"))
    put(vault, "notes/reference/Comment faire X.md", NOTE.format(kind="reference"))
    put(vault, "archive/old-task.md", TASK)
    put(vault, "journal/2026/2026-12-20.md", "---\ntype: journal\ndate: 2026-12-20\nsource: agent\n---\n")
    put(vault, "inbox/.gitkeep", "")
    assert problems(vault) == []


def test_missing_type(vault):
    put(vault, "tasks/t.md", TASK.replace("type: task\n", ""))
    level, rule, _, message = only(vault, "tasks/t.md")
    assert (level, rule) == ("error", "type")
    assert "missing `type`" in message and "type: task" in message


def test_missing_type_still_validates_against_folder_schema(vault):
    put(vault, "tasks/t.md", TASK.replace("type: task\n", "").replace("status: open", "status: urgent"))
    rules = {p[1] for p in problems(vault)}
    assert rules == {"type", "schema"}


def test_wrong_enum(vault):
    put(vault, "tasks/t.md", TASK.replace("status: open", "status: urgent"))
    level, rule, line, message = only(vault, "tasks/t.md")
    assert (level, rule, line) == ("error", "schema", 4)
    assert "status" in message and "'urgent' is not one of" in message


def test_missing_required_field(vault):
    put(vault, "tasks/t.md", TASK.replace("title: T\n", ""))
    assert only(vault, "tasks/t.md")[3] == "missing required field `title`"


def test_unquoted_numeric_id(vault):
    put(vault, "notes/fleeting/Idée.md", NOTE.format(kind="fleeting").replace('"20261220081500"', "20261220081500"))
    level, rule, line, message = only(vault, "notes/fleeting/Idée.md")
    assert (level, rule, line) == ("error", "schema", 4)
    assert "quote it" in message


def test_kind_folder_mismatch(vault):
    put(vault, "notes/literature/Example 2026.md", NOTE.format(kind="fleeting"))
    level, rule, _, message = only(vault, "notes/literature/Example 2026.md")
    assert (level, rule) == ("error", "kind")
    assert "notes/literature/" in message and "`literature`" in message


def test_admin_needs_reference(vault):
    put(vault, "admin/Impôts.md", NOTE.format(kind="personal"))
    assert only(vault, "admin/Impôts.md")[1] == "kind"


def test_note_outside_kind_folder(vault):
    put(vault, "notes/Sans dossier.md", NOTE.format(kind="fleeting"))
    put(vault, "notes/misc/Autre.md", NOTE.format(kind="fleeting"))
    assert {(p[1]) for p in problems(vault)} == {"folder"}


def test_type_folder_mismatch(vault):
    put(vault, "tasks/n.md", NOTE.format(kind="fleeting"))
    level, rule, _, message = only(vault, "tasks/n.md")
    assert rule == "folder" and "expected `task`" in message


@pytest.mark.parametrize("rel", [
    "tasks/Relancer Ada.md",
    "tasks/relancer_ada.md",
    "tasks/sub/relancer.md",
])
def test_bad_task_file_name(vault, rel):
    put(vault, rel, TASK)
    level, rule, _, message = only(vault, rel)
    assert (level, rule) == ("error", "filename")


@pytest.mark.parametrize("rel, text, needle", [
    ("inbox/idee.md", "---\ntype: capture\ncreated: 2026-12-20T08:15\nsource: agent\n---\nx\n", "YYYYMMDD-HHMM-<slug>"),
    ("inbox/20261340-0815-idee.md", "---\ntype: capture\ncreated: 2026-12-20T08:15\nsource: agent\n---\nx\n", "not a real"),
    ("handoff/20261220-0705-agent-to-owner.md",
     "---\ntype: handoff\nfrom: agent\nto: owner\nsubject: s\nstatus: open\ncreated: 2026-12-20T07:05\n---\n", "<from>-to-<to>"),
    ("handoff/20261220-0705-agent-to-code-x.md",
     "---\ntype: handoff\nfrom: agent\nto: owner\nsubject: s\nstatus: open\ncreated: 2026-12-20T07:05\n---\n", "`to: owner`"),
    ("briefs/20261220-0700-morning.md",
     "---\ntype: brief\nkind: morning\ndate: 2026-12-20\ncreated: 2026-12-20T07:00\nsource: agent\n---\n", "YYYYMMDD-<kind>"),
    ("briefs/20261220-evening.md",
     "---\ntype: brief\nkind: morning\ndate: 2026-12-20\ncreated: 2026-12-20T07:00\nsource: agent\n---\n", "`kind: morning`"),
    ("journal/2026/2026-12-21.md", "---\ntype: journal\ndate: 2026-12-20\nsource: agent\n---\n", "does not match"),
    ("journal/2026-12-20.md", "---\ntype: journal\ndate: 2026-12-20\nsource: agent\n---\n", "journal/YYYY/"),
    ("notes/fleeting/Pourquoi ?.md", NOTE.format(kind="fleeting"), "titles avoid ?"),
])
def test_file_name_rules(vault, rel, text, needle):
    put(vault, rel, text)
    level, rule, _, message = only(vault, rel)
    assert (level, rule) == ("error", "filename") and needle in message


def test_code_host_in_handoff_from_matches_code_in_name(vault):
    put(vault, "handoff/20261220-0705-code-to-agent-x.md",
        "---\ntype: handoff\nfrom: code@studio\nto: agent\nsubject: s\nstatus: open\ncreated: 2026-12-20T07:05\n---\n")
    assert problems(vault) == []


def test_missing_project_is_a_warning(vault):
    put(vault, "tasks/t.md", TASK.replace("status: open", "status: open\nproject: jardin"))
    assert only(vault, "tasks/t.md")[:2] == ("warning", "project")
    put(vault, "projects/jardin.md", "---\ntype: project\ntitle: Jardin\nstatus: active\ncreated: 2026-12-20\nsource: owner\n---\n")
    assert problems(vault) == []


def test_frontmatter_errors(vault):
    put(vault, "tasks/a.md", "no frontmatter\n")
    put(vault, "tasks/b.md", "---\ntype: task\ntitle: [unclosed\n---\n")
    assert [p[1] for p in problems(vault)] == ["frontmatter", "frontmatter"]


def test_stray_markdown_is_a_warning(vault):
    put(vault, "random.md", "x")
    put(vault, "misc/x.md", "x")
    put(vault, "docs/guide.md", "x")
    put(vault, "README.md", "x")
    assert [p[:2] for p in problems(vault)] == [("warning", "folder")] * 2


def test_cli_exit_codes(vault):
    from typer.testing import CliRunner
    from hyvault.cli import app

    runner = CliRunner()
    assert runner.invoke(app, ["--root", str(vault), "check"]).exit_code == 0
    put(vault, "tasks/t.md", TASK.replace("status: open", "status: open\nproject: nope"))
    assert runner.invoke(app, ["--root", str(vault), "check"]).exit_code == 0
    assert runner.invoke(app, ["--root", str(vault), "check", "--strict"]).exit_code == 1
    put(vault, "tasks/u.md", TASK.replace("status: open", "status: urgent"))
    result = runner.invoke(app, ["--root", str(vault), "check", "--json"])
    assert result.exit_code == 1 and '"ok": false' in result.output
    result = runner.invoke(app, ["--root", str(vault), "check", str(vault / "tasks" / "t.md")])
    assert result.exit_code == 0


def test_failure_handoff(vault):
    put(vault, "tasks/u.md", TASK.replace("status: open", "status: urgent"))
    report = check.run(vault)
    path = check.write_failure_handoff(vault, report)
    assert path.name == "20261220-0815-action-to-agent-check-failed.md"
    text = path.read_text()
    assert "tasks/u.md:4" in text and "from: action" in text and "source: action" in text
    assert check.write_failure_handoff(vault, check.run(vault)) is None  # same message already open
    assert check.run(vault, ["handoff"]).errors == []
