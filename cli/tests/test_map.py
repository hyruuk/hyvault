import json
import posixpath
import re
import subprocess
from datetime import date, datetime, timedelta
from urllib.parse import unquote

import pytest
from typer.testing import CliRunner

from hyvault import check, core, vaultmap
from hyvault.cli import app
from hyvault.knowledge import notes as knowledge_notes
from conftest import put

LINK = re.compile(r"\[((?:\\.|[^\[\]\\])*)\]\(([^()\s]+)\)")


def note(vault, rel, body="", **meta):
    kind = core.folder_rule(rel)[1]
    meta = {"type": "note", "kind": kind, "id": "20230301101010", "created": "2023-03-01T10:10", "source": "owner", **meta}
    return put(vault, rel, core.render(meta, body))


def task(vault, slug, body="", **meta):
    meta = {"type": "task", "title": slug, "status": "open", "created": "2026-12-01", "source": "owner", **meta}
    return put(vault, f"tasks/{slug}.md", core.render(meta, body))


def project(vault, slug, body="", **meta):
    meta = {"type": "project", "title": slug.capitalize(), "status": "active", "area": "research",
            "summary": "Un projet.", "created": "2026-01-01", "source": "owner", **meta}
    return put(vault, f"projects/{slug}.md", core.render(meta, body))


def day(vault, name, body=""):
    return put(vault, f"journal/{name[:4]}/{name}.md", f"---\ntype: journal\ndate: {name}\nsource: owner\n---\n{body}")


@pytest.fixture
def full(vault):
    """A small vault with something for every page."""
    put(vault, "docs/themes.md", "---\ntype: project\ntitle: Vault\nstatus: permanent\narea: other\nsummary: S\n"
        "created: 2026-01-01\nsource: owner\n---\n## Thèmes par tag\n\n- `tide` : Tide\n- `potager` : Potager\n- `vide` : Vide\n")
    project(vault, "serre", "[[Été (l'idée)]]\n")
    note(vault, "notes/fleeting/Été (l'idée).md", "Voir [[Papier]] et [[Nulle part]].\n", tags=["tide"])
    note(vault, "notes/drafts/Papier.md", tags=["Tide", "potager"], project="serre", created="2026-12-02T10:00")
    note(vault, "notes/personal/cuisine/Tarte & co.md")
    note(vault, "notes/fleeting/Seule.md")
    note(vault, "notes/personal/lists/Films.md", "- Un film\n")
    task(vault, "un", project="serre", status="done", done="2026-11-03")
    task(vault, "deux", project="serre", after="un")
    task(vault, "trois", project="serre", after="deux", status="waiting", waiting_on="Ada")
    task(vault, "orpheline", title="Tâche [x] *seule*", due="2027-01-10")
    day(vault, "2024-03-07", "Relu [[Papier]].\nTEXTE PRIVÉ\n")
    day(vault, "2024-03-08")
    put(vault, "knowledge/related.json", json.dumps({"notes": {
        "notes/personal/cuisine/Tarte & co.md": [{"path": "notes/drafts/Papier.md", "score": 0.7},
                                                 {"path": "notes/fleeting/Disparue.md", "score": 0.6}],
        "notes/fleeting/Été (l'idée).md": [{"path": "notes/drafts/Papier.md", "score": 0.7},
                                          {"path": "notes/fleeting/Seule.md", "score": 0.6}]}}))
    put(vault, "knowledge/refused.json", json.dumps(
        {"pairs": [["notes/fleeting/Seule.md", "notes/fleeting/Été (l'idée).md"]]}))
    return vault


def pages(vault):
    return {rel.removeprefix("map/"): text for rel, text in vaultmap.build(vault, core.now().date()).items()}


def sections(text):
    """Heading -> text below it."""
    parts = re.split(r"^#+ (.+)$", text, flags=re.M)
    return dict(zip(parts[1::2], (p.strip() for p in parts[2::2])))


def dead_links(vault):
    """Links of map/ that do not lead to a file, and `](` that are not a link."""
    bad = []
    for path in (vault / "map").rglob("*.md"):
        text = path.read_text(encoding="utf-8")
        found = LINK.findall(text)
        if len(found) != len(re.findall(r"(?<!\\)\]\(", text)):
            bad.append(f"{path}: malformed link")
        bad += [f"{path}: {href}" for _, href in found
                if not (path.parent / unquote(href)).is_file() or not href.isascii()]
    return bad


# ---------------------------------------------------------------- links and text

def test_every_link_leads_to_a_file(full):
    vaultmap.run(full)
    assert dead_links(full) == []


def test_every_file_and_every_page_can_be_reached_from_the_entry(full):
    vaultmap.run(full)
    seen, todo = set(), [vaultmap.HOME]
    while todo:
        page = todo.pop()
        if page in seen or not page.startswith("map/"):
            seen.add(page)
            continue
        seen.add(page)
        text = (full / page).read_text(encoding="utf-8")
        todo += [posixpath.normpath(posixpath.join(posixpath.dirname(page), unquote(h))) for _, h in LINK.findall(text)]
    files = {p.relative_to(full).as_posix() for d in (*vaultmap.SOURCES, "map") for p in (full / d).rglob("*.md")}
    assert files <= seen


def test_titles_cannot_break_links(vault):
    title = r"a]b [c](d) `e` *f* _g_ <h> \ vgdl_run &amp; $x$ |" + "\nsuite"
    task(vault, "t", title=title)
    note(vault, "notes/fleeting/Été 100% (vrai), d'accord & co_.md")
    vaultmap.run(vault)
    assert dead_links(vault) == []
    text = pages(vault)["projets/sans-projet.md"]
    shown, href = next(m for m in LINK.findall(text) if m[1] == "../../tasks/t.md")
    assert re.sub(r"\\([^\w\s]|_)", r"\1", shown) == " ".join(title.split())
    assert r"\[c\](d) \`e\` \*f\* \_g\_ \<h>" in shown and "vgdl_run" in shown and r"\&amp;" in shown
    assert "../notes/fleeting/%C3%89t%C3%A9%20100%25%20%28vrai%29%2C%20d%27accord%20%26%20co_.md" in pages(vault)["toutes-les-notes.md"]


def test_code_spans_hold_backticks():
    assert vaultmap.code("[[a]]") == "`[[a]]`"
    assert vaultmap.code("a`b``c") == "```a`b``c```"
    assert vaultmap.code("`a") == "`` `a ``"


def test_only_standard_markdown_and_no_text_of_the_files(full):
    for name, text in pages(full).items():
        assert vaultmap.MARKERS.fullmatch(text.split("\n")[0]) and text.split("\n")[1:3][1].startswith("# ") and text.endswith("\n") and "\n\n\n" not in text
        assert "TEXTE PRIVÉ" not in text and "Un film" not in text
        if name != "liens-a-reparer.md":
            assert "[[" not in text


def test_no_page_has_the_name_of_a_file(full):
    names = {knowledge_notes.key(d.stem) for d in vaultmap.read_docs(full)}
    stems = [posixpath.basename(p).removesuffix(".md") for p in pages(full)]
    assert not names & set(stems) and len(stems) == len(set(stems))


# ---------------------------------------------------------------- what the pages say

def test_theme_page(full):
    tide = sections(pages(full)["themes/theme-tide.md"])
    assert "[Papier](../../notes/drafts/Papier.md)" in tide["Brouillons"]
    assert "autour-ete-l-idee.md" in tide["Idées"]
    assert "theme-potager.md" in tide["Thèmes voisins"] and "projet-serre.md" in tide["Projets"]
    assert "mois-2026-12.md" in tide["Mois"] and "mois-2023-03.md" in tide["Mois"]
    assert "Aucune note" in pages(full)["themes/theme-vide.md"]


def test_themes_fall_back_to_the_clusters(vault):
    note(vault, "notes/fleeting/A.md")
    put(vault, "knowledge/themes.json", json.dumps({"themes": [
        {"id": "t00", "label": "Divers", "notes": []}, {"id": "t03", "label": "Un nom", "notes": ["notes/fleeting/A.md"]}]}))
    assert [p for p in pages(vault) if p.startswith("themes/")] == ["themes/theme-t03.md"]


def test_project_page(full):
    serre = sections(pages(full)["projets/projet-serre.md"])
    assert serre["Tâches qui s'enchaînent"].splitlines() == [
        "1. [un](../../tasks/un.md) (terminée)", "2. [deux](../../tasks/deux.md) (à faire)",
        "3. [trois](../../tasks/trois.md) (en attente)"]
    assert serre["À faire"] == "- [deux](../../tasks/deux.md)"  # `un` is finished: not locked
    assert "attend : Ada, après [deux]" in serre["En attente"]
    assert "(3 novembre 2026)" in serre["Terminées"]
    assert "Papier" in serre["Notes"] and "Été (l'idée)" in serre["Notes"]  # by field, and by the project's link
    assert "échéance : 10 janvier 2027" in pages(full)["projets/sans-projet.md"]


def test_chains_branch_and_ignore_dropped_tasks_and_loops(vault):
    task(vault, "a")
    task(vault, "b1", after="a")
    task(vault, "b2", after="a")
    task(vault, "c2", after="b2")
    task(vault, "x", after="z")
    task(vault, "z", after="x")
    task(vault, "entre", after="x")
    task(vault, "d", status="dropped")
    task(vault, "e", after="d")
    task(vault, "f", after="nulle-part")
    v = vaultmap.Vault(vault, core.now().date())
    chains = [[t.stem for t in v.chain(t)] for t in v.tasks if t in v.next and t not in v.after]
    assert chains == [["a", "b2", "c2", "b1"], ["x", "entre"]]
    text = pages(vault)["projets/sans-projet.md"]
    assert "4. [b1](../../tasks/b1.md) (à faire, après [a](../../tasks/a.md))" in text


def test_month_page(full):
    march = pages(full)["mois/mois-2024-03.md"]
    assert "# Mars 2024" in march and "← mars 2023" in march and "novembre 2026 →" in march
    assert "- [8](../../journal/2024/2024-03-08.md)" in march
    assert "- [7 mars](../../journal/2024/2024-03-07.md), qui mène à [Papier](../../notes/drafts/Papier.md)" in march
    november = sections(pages(full)["mois/mois-2026-11.md"])
    assert "un.md" in november["Tâches terminées"]
    december = sections(pages(full)["mois/mois-2026-12.md"])
    assert "Sans projet" in december["Tâches notées"] and "Papier" in december["Notes écrites"]


def test_around_a_note(full):
    paper = sections(pages(full)["notes/autour-papier.md"])
    assert "mois-2024-03.md" in paper["On y arrive depuis"]  # the journal day, and its month
    assert "autour-ete-l-idee.md" in paper["On y arrive depuis"]
    summer = pages(full)["notes/autour-ete-l-idee.md"]
    assert "Papier" in sections(summer)["Elle mène à"]
    assert "Proches par le sens" not in summer  # one is linked already, the other was refused
    assert "Papier" in sections(pages(full)["notes/autour-tarte-co.md"])["Proches par le sens"]
    assert "notes/autour-seule.md" not in pages(full) and "notes/autour-films.md" not in pages(full)


def test_same_titles_get_their_own_page(vault):
    note(vault, "notes/fleeting/Écho.md", "[[Cible]]")
    note(vault, "notes/drafts/Echo.md", "[[Cible]]")
    note(vault, "notes/drafts/Cible.md")
    assert {"notes/autour-echo.md", "notes/autour-echo-2.md"} <= pages(vault).keys()


def test_notes_without_links(full):
    found = sections(pages(full)["notes-sans-lien.md"])
    assert "proche de [Papier]" in found["Avec une voisine possible"]
    assert found["Sans voisine"] == "- [Seule](../notes/fleeting/Seule.md)"


def test_links_are_resolved_like_in_the_app(vault):
    note(vault, "notes/drafts/Cible.md")
    task(vault, "t", title="Une tâche")
    put(vault, "docs/x.md", "x")
    note(vault, "notes/fleeting/A.md", "\n".join([
        "[[cible|alias]] [[Cible#h]] [[notes/drafts/Cible]] [[t]] [[Une tâche]] ![[image.png]]",
        "[ok](../drafts/Cible.md#h) [doc](../../docs/x.md) [web](https://a.b/c.md) `[[code]]`",
        "```", "[[code]]", "```",
        "[[Absente|alias]] [non](../drafts/Non.md)",
    ]))
    v = vaultmap.Vault(vault, core.now().date())
    a = v.by_path["notes/fleeting/a.md"]
    assert [d.path for d in a.links] == ["notes/drafts/Cible.md", "tasks/t.md"]
    lines = a.body.splitlines()
    assert [(b.line, b.text) for b in v.broken] == [(13, "[[Absente|alias]]"), (13, "[non](../drafts/Non.md)")]
    assert (vault / a.path).read_text().splitlines()[12] == lines[5]
    assert "ligne 13 : `[[Absente|alias]]`" in pages(vault)["liens-a-reparer.md"]


# ---------------------------------------------------------------- forgotten notes

def test_forgotten_notes_are_stable_in_a_week_and_all_come_back(vault):
    for i in range(60):
        note(vault, f"notes/fleeting/N{i}.md")
    note(vault, "notes/fleeting/Récente.md", created="2026-12-01T10:00")
    note(vault, "notes/personal/people/Quelqu'un.md")
    monday = date(2026, 12, 21)

    def drawn(today):
        return [n.title for n in vaultmap.Vault(vault, today).forgotten()]

    week = drawn(monday)
    assert drawn(monday + timedelta(days=6)) == week != drawn(monday + timedelta(days=7))
    for i in range(60, 70):
        note(vault, f"notes/fleeting/N{i}.md")
    assert [t for t in drawn(monday) if t in week] == week
    start = date.fromordinal((monday.toordinal() // 7 // 12) * 12 * 7 + 1)  # the Monday a cycle starts
    cycle = [t for w in range(12) for t in drawn(start + timedelta(weeks=w))]
    assert sorted(cycle) == sorted(f"N{i}" for i in range(70))


# ---------------------------------------------------------------- writing

def snapshot(vault):
    return {p.relative_to(vault): (p.read_bytes(), p.stat().st_mtime_ns) for p in vault.rglob("*") if p.is_file()}


def test_second_run_writes_nothing_and_a_change_only_its_pages(full):
    outside = snapshot(full)
    first = vaultmap.run(full)
    assert len(first.written) == first.pages
    before = snapshot(full)
    assert {k: v for k, v in before.items() if k.parts[0] != "map"} == outside
    again = vaultmap.run(full)
    assert (again.written, again.removed, again.foreign) == ([], [], []) and snapshot(full) == before
    task(full, "deux", project="serre", after="un", status="today")
    assert vaultmap.run(full).written == ["map/projets/projet-serre.md"]


def test_stale_pages_go_and_other_files_stay(full):
    vaultmap.run(full)
    put(full, "map/Mes idées.md", "à moi\n")
    put(full, "map/listes.md", "écrit à la main\n")
    (full / "projects/serre.md").unlink()
    (full / "docs/themes.md").unlink()
    result = vaultmap.run(full)
    assert "map/projets/projet-serre.md" in result.removed and "map/themes/theme-tide.md" in result.removed
    assert not (full / "map/themes").exists()
    assert result.foreign == ["map/Mes idées.md", "map/listes.md"]
    assert (full / "map/listes.md").read_text() == "écrit à la main\n"


def test_map_must_be_a_real_folder(full, tmp_path):
    (tmp_path / "ailleurs").mkdir()
    (full / "map").symlink_to(tmp_path / "ailleurs")
    with pytest.raises(core.VaultError):
        vaultmap.run(full)
    assert list((tmp_path / "ailleurs").iterdir()) == []


def test_empty_vault(vault):
    vaultmap.run(vault)
    assert dead_links(vault) == []


def test_check_and_knowledge_do_not_take_the_map_as_content(full):
    before, notes = check.run(full), knowledge_notes.collect(full)
    vaultmap.run(full)
    after = check.run(full)
    assert after.items == before.items and [str(i) for i in after.issues] == [str(i) for i in before.issues]
    assert knowledge_notes.collect(full) == notes


def test_command_commits_only_its_pages(full):
    def git(*args):
        return subprocess.run(["git", *args], cwd=full, capture_output=True, text=True, check=True).stdout

    def run(*args):
        result = CliRunner().invoke(app, ["--root", str(full), "map", *args])
        assert result.exit_code == 0, result.output
        return result.output

    git("init", "-q")
    git("config", "user.name", "t")
    git("config", "user.email", "t@example.org")
    git("add", "-A")
    git("commit", "-qm", "start")
    run("--no-commit")  # e.g. a night stopped before its commit
    put(full, "map/a-moi.md", "à moi\n")
    put(full, "notes/fleeting/Autre.md", "pas fini")
    assert "committed" in run("--no-push")
    assert git("log", "-1", "--format=%s").strip() == "code@testhost: map"
    assert git("status", "--porcelain", "-uall").splitlines() == ["?? map/a-moi.md", "?? notes/fleeting/Autre.md"]
    assert "committed" not in run("--no-push")
    (full / "projects/serre.md").unlink()
    run("--no-push")
    assert "map/projets/projet-serre.md" not in git("ls-files", "map")


def test_today_comes_from_the_vault_timezone(full, monkeypatch):
    monkeypatch.setattr(core, "now", lambda root=None: datetime(2026, 12, 28, 3, 30))
    vaultmap.run(full)
    assert "Semaine du 28 décembre 2026" in (full / "map/notes-oubliees.md").read_text()


def test_pages_follow_the_language(full):
    french = vaultmap.run(full)
    put(full, "config.yaml", "language: en\n")
    english = vaultmap.run(full)
    assert len(english.removed) >= french.pages - 5 and english.foreign == []  # its own pages in any language
    assert dead_links(full) == []
    made = pages(full)
    assert "# Links to fix" in made["links-to-fix.md"] and "Waiting" in sections(made["projects/project-serre.md"])
    assert "3 November 2026" in made["projects/project-serre.md"] and "# March 2024" in made["months/month-2024-03.md"]
    assert not any(re.search(r"\b(Tâches|Notes écrites|autour|Projets)\b", text) for text in made.values())


def test_pages_of_the_earlier_name_are_ours(vault, tmp_path):
    assert vaultmap.is_ours(put(tmp_path, "a.md", "<!-- Page générée par `vault map` : ne pas modifier. -->\n"))
    assert not vaultmap.is_ours(put(tmp_path, "b.md", "<!-- about `other map` -->\n"))
