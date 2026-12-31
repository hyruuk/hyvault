import pytest

from hyvault import core

BODY = "Body line 1\n\n  indented line, trailing spaces   \n---\nnot frontmatter\n"
TASK = """---
type: task
title: Relancer Ada
status: waiting          # open | today | waiting
tags: [garden, data]
links:
  - https://example.org
  - https://example.com
# a comment line
due: 2027-01-10
created: 2026-12-20T08:15
source: agent
---
""" + BODY


def test_parse_normalises_dates_and_keeps_body():
    meta, body = core.parse(TASK)
    assert meta["due"] == "2027-01-10"
    assert meta["created"] == "2026-12-20T08:15"
    assert meta["tags"] == ["garden", "data"]
    assert body == BODY


def test_parse_datetime_with_seconds():
    meta, _ = core.parse("---\ncreated: 2026-12-20 08:15:00\n---\n")
    assert meta["created"] == "2026-12-20T08:15:00"


def test_set_fields_changes_only_the_fields_asked():
    out = core.set_fields(TASK, {"status": "done", "done": "2026-12-21", "title": None})
    meta, body = core.parse(out)
    assert meta["status"] == "done" and meta["done"] == "2026-12-21" and "title" not in meta
    assert body == core.parse(TASK)[1]
    # every other line is byte-identical and in the same order
    untouched = [line for line in TASK.splitlines() if not line.startswith(("status:", "title:"))]
    assert [line for line in out.splitlines() if not line.startswith(("status:", "done:"))] == untouched
    assert out.index("tags:") < out.index("links:") < out.index("# a comment line") < out.index("due:")


def test_set_fields_replaces_a_multiline_value():
    out = core.set_fields(TASK, {"links": ["https://x.org"]})
    assert "example.com" not in out
    assert core.parse(out)[0]["links"] == ["https://x.org"]


def test_render_round_trip():
    meta = {"type": "note", "kind": "fleeting", "id": "20261220081500", "created": "2026-12-20T08:15",
            "title": "Re: a: b", "tags": ["a", "b"], "empty": None}
    text = core.render(meta, "Texte\n")
    assert "id: '20261220081500'" in text  # quoted, stays a string
    assert "created: 2026-12-20T08:15\n" in text
    parsed, body = core.parse(text)
    assert parsed == {k: v for k, v in meta.items() if v is not None}
    assert body == "Texte\n"


@pytest.mark.parametrize("text", ["no frontmatter\n", "---\ntype: task\n", "---\n- a\n- b\n---\n", "---\na: [\n---\n"])
def test_bad_frontmatter(text):
    with pytest.raises(core.FrontmatterError):
        core.parse(text)


@pytest.mark.parametrize("title, slug", [
    ("Relancer Ada pour les données du jardin", "relancer-ada-pour-les-donnees-du-jardin"),
    ("Cœur & âme : l'été!", "coeur-ame-l-ete"),
    ("???", "item"),
])
def test_slugify(title, slug):
    assert core.slugify(title) == slug


def test_unique_path(tmp_path):
    (tmp_path / "a.md").touch()
    (tmp_path / "a-2.md").touch()
    assert core.unique_path(tmp_path, "a").name == "a-3.md"
    assert core.unique_path(tmp_path, "b").name == "b.md"


@pytest.mark.parametrize("rel, expected", [
    ("tasks/x.md", ("task", None)),
    ("notes/drafts/x.md", ("note", "draft")),
    ("notes/personal/cuisine/Tarte.md", ("note", "personal")),
    ("notes/reference/x.md", ("note", "reference")),
    ("admin/Impôts.md", ("note", "reference")),
    ("archive/x.md", (None, None)),
])
def test_folder_rule(rel, expected):
    assert core.folder_rule(rel) == expected


def test_find_root(tmp_path, monkeypatch, vault):
    (vault / "tasks" / "deep").mkdir()
    monkeypatch.chdir(vault / "tasks" / "deep")
    assert core.find_root() == vault
    monkeypatch.setenv("HYVAULT_ROOT", str(vault))
    monkeypatch.chdir(tmp_path)
    assert core.find_root() == vault
    with pytest.raises(core.VaultError):
        core.find_root(tmp_path)
    monkeypatch.delenv("HYVAULT_ROOT")
    with pytest.raises(core.VaultError):
        core.find_root()
    with pytest.raises(core.VaultError):
        core.use(tmp_path)
    core.use(vault)
    assert core.find_root() == vault
