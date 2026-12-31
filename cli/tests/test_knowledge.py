import hashlib
import json

import numpy as np
import pytest
from typer.testing import CliRunner

from conftest import put
from hyvault import cli
from hyvault.knowledge import embed, graph, job, jsonout, notes, themes

TOPICS = ["cuisine", "abeilles", "emergence", "langues"]


class FakeEmbedder:
    """Deterministic vectors: one axis per topic word found in the text, plus a little hash noise."""

    model = "fake-embed"

    def __init__(self):
        self.calls = 0
        self.texts = 0

    def embed(self, texts):
        self.calls += 1
        self.texts += len(texts)
        out = []
        for text in texts:
            v = np.zeros(8, dtype=np.float32)
            low = text.lower()
            for i, word in enumerate(TOPICS):
                v[i] = low.count(word)
            seed = int(hashlib.sha256(text.encode()).hexdigest()[:8], 16)
            v[4:] = np.random.default_rng(seed).random(4) * 0.05
            if not v[:4].any():
                v[4:] += 1
            out.append(v)
        return np.array(out)


class FakeLabeler:
    model = "fake-llm"

    def __init__(self):
        self.calls = []

    def label(self, keywords, titles):
        self.calls.append((tuple(keywords), tuple(titles)))
        return f"Thème {keywords[0]}" if keywords else None


def note(root, rel, body, tags=None, kind="fleeting"):
    tag_line = f"tags: [{', '.join(tags)}]\n" if tags else ""
    return put(root, rel, f"---\ntype: note\nkind: {kind}\nid: \"20261220081500\"\ncreated: 2026-12-20T08:15\n"
                          f"source: owner\n{tag_line}---\n{body}\n")


@pytest.fixture
def kvault(vault):
    """Three topics of four notes, plus one note about nothing in particular."""
    bodies = {
        "cuisine": ["Tarte au citron, cuisine du dimanche avec beurre et sucre.",
                    "La cuisine des lentilles : laurier, carotte, beurre.",
                    "Pain au levain, cuisine lente, farine et sel.",
                    "Cuisine : risotto au beurre et parmesan."],
        "abeilles": ["Potager et abeilles : Semis sous la serre, abeilles et fleurs.",
                 "Plan des semis pour les abeilles, calendrier.",
                 "Récolte et abeilles pendant l'été.",
                 "Planting calendars and abeilles."],
        "emergence": ["Emergence et systèmes complexes, emergence faible et forte.",
                      "Avalanches de sable et emergence près du point critique.",
                      "Emergence causale et coarse-graining des systèmes.",
                      "Self-organised criticality and emergence in sand."],
    }
    for topic, texts in bodies.items():
        kind = "personal" if topic == "cuisine" else "fleeting"
        folder = "personal" if topic == "cuisine" else "fleeting"
        for i, body in enumerate(texts):
            note(vault, f"notes/{folder}/{topic.capitalize()} {i + 1}.md", body, kind=kind)
    note(vault, "notes/fleeting/Seul.md", "Une pensée sans rapport.")
    # Links: alias, heading, case-insensitive, unresolved, self.
    note(vault, "notes/fleeting/Abeilles 1.md",
         "Potager et abeilles : Semis sous la serre, abeilles et fleurs. Voir [[abeilles 2|les annotations]], "
         "[[Abeilles 3#Mouvements]], [[Note absente]], [[Abeilles 1]].")
    return vault


def run(root, **kw):
    kw.setdefault("embedder", FakeEmbedder())
    kw.setdefault("labeler", FakeLabeler())
    return job.run(root, **kw)


def load(root, name):
    return json.loads((root / "knowledge" / name).read_text(encoding="utf-8"))


# ---------------------------------------------------------------- notes, links, text

def test_wikilink_targets():
    body = "[[A]] [[B|alias]] [[C#Heading]] [[D^block]] ![[E.md]] [[folder/F]] [[A]]"
    assert notes.wikilinks(body) == ["A", "B", "C", "D", "E", "F"]


def test_clean_strips_markdown_urls_and_link_brackets():
    text = "# Titre\n**gras** voir [[Autre note|l'autre]] et [site](https://x.org/a) https://y.org/b `code`"
    out = notes.clean(text)
    assert "http" not in out and "[[" not in out and "**" not in out and "#" not in out
    assert "l'autre" in out and "site" in out and "gras" in out


def test_ignored_lines_say_nothing_about_a_note(vault):
    note(vault, "notes/fleeting/A.md", "## Summary\nLes abeilles.\n📎 enregistrement.m4a\n## Summary of results\nVoir [[B]].\n"
                                       "```mermaid\ngraph TD\n```\nzotero://select/items/ABC")
    found = notes.collect(vault)[0]
    assert "enregistrement" not in found.text and "Les abeilles." in found.text
    assert "Summary of results" in found.text and "Summary\n" not in found.text  # whole lines only
    assert "mermaid" not in found.text and "zotero" not in found.text and found.links == ["B"]


def test_resolve_links_by_stem_case_insensitive(kvault):
    found = notes.resolve_links(notes.collect(kvault))
    assert found == {("notes/fleeting/Abeilles 1.md", "notes/fleeting/Abeilles 2.md"),
                     ("notes/fleeting/Abeilles 1.md", "notes/fleeting/Abeilles 3.md")}


def test_collect_reads_notes_and_admin_only(kvault):
    put(kvault, "admin/Visa.md", "---\ntype: note\nkind: reference\ncreated: 2026-12-20T08:15\nsource: owner\n---\nVisa.\n")
    put(kvault, "tasks/a.md", "---\ntype: task\ntitle: A\nstatus: open\ncreated: 2026-12-20T08:15\nsource: owner\n---\n")
    paths = [n.path for n in notes.collect(kvault)]
    assert "admin/Visa.md" in paths and "tasks/a.md" not in paths and len(paths) == 14


# ---------------------------------------------------------------- embeddings

def test_chunks_overlap_and_cover():
    text = " ".join(f"mot{i}" for i in range(800))
    parts = embed.chunks(text, size=1500, overlap=200)
    assert len(parts) > 1 and all(len(p) <= 1500 for p in parts)
    assert parts[0][-100:].split()[-1] in parts[1]  # overlap
    assert parts[-1].endswith("mot799")
    assert embed.chunks("court") == ["court"]


def test_embed_cache_reused(tmp_path):
    ns = [notes.Note("a.md", "A", "fleeting", [], " ".join(f"cuisine{i}" for i in range(500))), notes.Note("b.md", "B", "fleeting", [], "abeilles")]
    fake = FakeEmbedder()
    cache = embed.Cache(tmp_path / "e.npz")
    m1, s1 = embed.embed_notes(ns, fake, cache)
    cache.save()
    assert s1["chunks"] > 2 and s1["embedded"] == s1["chunks"]
    assert np.allclose(np.linalg.norm(m1, axis=1), 1)
    fake2 = FakeEmbedder()
    m2, s2 = embed.embed_notes(ns, fake2, embed.Cache(tmp_path / "e.npz"))
    assert s2["embedded"] == 0 and fake2.calls == 0 and np.allclose(m1, m2)


# ---------------------------------------------------------------- the job

def test_outputs_shape_and_themes(kvault):
    result = run(kvault)
    assert {p.name for p in result.written} == {"related.json", "themes.json", "graph.json"}
    rel, th, gr = load(kvault, "related.json"), load(kvault, "themes.json"), load(kvault, "graph.json")
    assert rel["model"] == "fake-embed" and len(rel["notes"]) == 13
    for path, items in rel["notes"].items():
        assert len(items) <= 5
        assert all(i["score"] >= rel["min_score"] and i["path"] != path for i in items)
        assert [i["score"] for i in items] == sorted((i["score"] for i in items), reverse=True)
    groups = {t["id"]: t for t in th["themes"]}
    real = [t for t in th["themes"] if t["id"] != themes.DIVERS]
    assert len(real) == 3
    for t in real:
        stems = {p.split("/")[-1].split()[0] for p in t["notes"]}
        assert len(stems) == 1 and t["size"] == 4 and t["label"].startswith("Thème ")
        assert t["proposed_by"] == "fake-llm" and not t["named"]
    assert groups[themes.DIVERS]["notes"] == ["notes/fleeting/Seul.md"] and not groups[themes.DIVERS]["research"]
    # Personal notes are clustered apart: the cooking theme is the only one that is not research.
    assert {t["notes"][0].split("/")[1]: t["research"] for t in real} == {"personal": False, "fleeting": True}
    node_themes = {n["id"]: n["theme"] for n in gr["nodes"]}
    assert node_themes["notes/fleeting/Seul.md"] == themes.DIVERS and len(gr["nodes"]) == 13
    kinds = {(e["source"], e["target"], e["kind"]) for e in gr["edges"]}
    assert ("notes/fleeting/Abeilles 1.md", "notes/fleeting/Abeilles 2.md", "link") in kinds
    sims = [e for e in gr["edges"] if e["kind"] == "similar"]
    assert sims and all(e["weight"] >= gr["min_score"] and e["source"] < e["target"] for e in sims)
    # Each node chose at most 3 similar neighbours; a pair never has both a link and a similar edge.
    pairs = {frozenset((e["source"], e["target"])) for e in gr["edges"] if e["kind"] == "link"}
    assert not any(frozenset((e["source"], e["target"])) in pairs for e in sims)


def test_linked_notes_are_not_suggested(kvault):
    run(kvault)
    rel = load(kvault, "related.json")["notes"]
    assert "notes/fleeting/Abeilles 2.md" not in {i["path"] for i in rel["notes/fleeting/Abeilles 1.md"]}
    assert "notes/fleeting/Abeilles 1.md" not in {i["path"] for i in rel["notes/fleeting/Abeilles 2.md"]}  # either direction
    assert "notes/fleeting/Abeilles 4.md" in {i["path"] for i in rel["notes/fleeting/Abeilles 1.md"]}


def test_refused_pairs_are_skipped_in_any_order(kvault):
    run(kvault)
    rel = load(kvault, "related.json")["notes"]
    assert "notes/personal/Cuisine 2.md" in {i["path"] for i in rel["notes/personal/Cuisine 1.md"]}
    put(kvault, "knowledge/refused.json",
        json.dumps({"pairs": [["notes/personal/Cuisine 2.md", "notes/personal/Cuisine 1.md"]]}))
    result = run(kvault)
    assert not result.skipped  # refused.json is part of the inputs
    rel = load(kvault, "related.json")["notes"]
    assert "notes/personal/Cuisine 2.md" not in {i["path"] for i in rel["notes/personal/Cuisine 1.md"]}
    assert "notes/personal/Cuisine 1.md" not in {i["path"] for i in rel["notes/personal/Cuisine 2.md"]}
    edges = load(kvault, "graph.json")["edges"]
    assert not any({e["source"], e["target"]} == {"notes/personal/Cuisine 1.md", "notes/personal/Cuisine 2.md"}
                   for e in edges)


def test_thresholds(kvault, monkeypatch):
    monkeypatch.setitem(job.DEFAULTS, "related_min", 0.999)
    monkeypatch.setitem(job.DEFAULTS, "similar_min", 0.9999)
    run(kvault)
    rel = load(kvault, "related.json")
    assert rel["min_score"] == 0.999
    assert all(i["score"] >= 0.999 for items in rel["notes"].values() for i in items)
    assert not [e for e in load(kvault, "graph.json")["edges"] if e["kind"] == "similar" and e["weight"] < 0.9999]


def test_bars_follow_the_score_distribution():
    rng = np.random.default_rng(0)
    v = embed.unit(rng.normal(size=(40, 16)) + 3)  # everything looks alike
    sims = v @ v.T
    r, s = job.bars(sims, dict(job.DEFAULTS))
    assert r > job.DEFAULTS["related_min"] and s > job.DEFAULTS["similar_min"] and s >= r
    assert job.bars(sims[:10, :10], dict(job.DEFAULTS)) == (0.45, 0.6)  # small vaults: the floors


def test_skip_when_nothing_changed_and_force(kvault):
    fake = FakeEmbedder()
    run(kvault, embedder=fake)
    again = run(kvault)
    assert again.skipped and not again.written
    forced = run(kvault, force=True)
    assert not forced.skipped and forced.written == []  # same content: files left as they were
    note(kvault, "notes/fleeting/Abeilles 5.md", "Encore des abeilles et des jeux.")
    changed = run(kvault)
    assert not changed.skipped and changed.stats["embedded"] == 1


def test_theme_ids_are_stable_and_names_persist(kvault):
    run(kvault)
    first = {t["id"]: set(t["notes"]) for t in load(kvault, "themes.json")["themes"]}
    abeilles_id = next(i for i, ps in first.items() if "notes/fleeting/Abeilles 1.md" in ps)
    put(kvault, "docs/themes.md",
        "---\ntype: project\ntitle: Vault\nstatus: active\narea: other\ncreated: 2026-12-20\nsource: owner\n---\n"
        f"## Thèmes\n- {abeilles_id}: Potager et sols\n\n## Autre\n- t99: pas un nom\n")
    for i in range(5, 8):
        note(kvault, f"notes/fleeting/Emergence {i}.md", "Encore de l'emergence dans les systèmes.")
    labeler = FakeLabeler()
    run(kvault, labeler=labeler)
    second = {t["id"]: t for t in load(kvault, "themes.json")["themes"]}
    for tid, ps in first.items():
        if tid != themes.DIVERS:
            assert ps <= set(second[tid]["notes"])  # same ids, members kept
    assert second[abeilles_id]["label"] == "Potager et sols" and second[abeilles_id]["named"]
    assert second[abeilles_id]["proposed"].startswith("Thème ")
    assert labeler.calls == []  # matched themes keep their proposed name: no new model call
    assert "t99" not in second


def test_new_theme_gets_a_new_id(kvault):
    run(kvault)
    before = {t["id"] for t in load(kvault, "themes.json")["themes"]}
    for i in range(1, 5):
        note(kvault, f"notes/personal/Langues {i}.md", f"Langues : japonais, langues et kanji {i}.")
    run(kvault)
    after = {t["id"]: t for t in load(kvault, "themes.json")["themes"]}
    new = set(after) - before
    assert len(new) == 1
    assert all(p.split("/")[-1].startswith("Langues") for p in after[new.pop()]["notes"])


def test_match_ids_jaccard():
    previous = [{"id": "t01", "notes": ["a", "b", "c"]}, {"id": "t04", "notes": ["x", "y"]},
                {"id": "t00", "notes": ["z"]}]
    ids = themes.match_ids([["a", "b", "d"], ["x", "q", "r", "s"], ["z", "w", "v"]], previous, reserved={"t07"})
    assert ids == ["t01", "t08", "t09"]  # 2/4 >= 0.5 keeps t01; 1/5 is a new theme; ids after t07


def test_overrides_section_only(vault):
    put(vault, "docs/themes.md", "---\ntype: project\n---\n## Themes\n- t01: Émergence\n* t02 — Cuisine\n"
                                    "## Ensuite\n- t03: non\n")
    assert themes.overrides(vault) == {"t01": "Émergence", "t02": "Cuisine"}


def test_keywords_bilingual_stopwords_and_folding():
    groups = [
        ["Les jeux et les jardins : the games and the garden, https://example.org [[Jeu]]",
         "Un jeu, des jeux ; game theory with games and émergence", "the emergence of games in the garden"],
        ["La tarte au citron avec du beurre", "Le citron et le beurre pour la tarte"],
    ]
    kw = themes.keywords(groups)
    assert kw[0][0] in ("jeu", "game") and {"jeu", "game"} <= set(kw[0])
    assert "games" not in kw[0] and "jeux" not in kw[0]  # plurals folded
    assert not {"les", "the", "and", "with", "des", "https", "example"} & set(kw[0] + kw[1])
    assert set(kw[1][:3]) == {"tarte", "citron", "beurre"}
    assert themes.keywords([["émergence emergence", "émergence systeme"]])[0][0] == "émergence"  # one spelling


def test_keywords_need_to_be_distinctive_and_polite():
    groups = [
        ["Le modèle du tide et l'attention, question de model.", "Tide, attention et model du jeu.",
         "Tide : what the fuck, fuck attention model."],
        ["Le model des avalanches, question ouverte.", "Avalanches et criticité, un model.", "Model avalanches."],
        ["Model du citron.", "Citron et model.", "Une question de citron, model."],
    ]
    kw = themes.keywords(groups)
    assert kw[0][:2] == ["attention", "tide"] or kw[0][:2] == ["tide", "attention"]
    assert "model" not in kw[0] + kw[1] + kw[2]  # in every theme: says nothing
    assert "question" not in kw[0] + kw[1] + kw[2]  # generic, and not much more frequent anywhere
    assert "fuck" not in kw[0]
    assert themes.keywords([["Fuck fuck", "fuck merde"]]) == [[]]


def test_tidy_label():
    assert themes.tidy_label('"potager et abeilles".\n\nExplication...') == "Potager et abeilles"
    assert themes.tidy_label("Thème : Cuisine") == "Cuisine"
    assert themes.tidy_label("Voici une très longue phrase qui ne ressemble pas du tout à un nom") is None


def test_keyword_fallback_when_no_labeler(kvault):
    class Down(FakeLabeler):
        def label(self, keywords, titles):
            return None

    run(kvault, labeler=Down())
    real = [t for t in load(kvault, "themes.json")["themes"] if t["id"] != themes.DIVERS]
    assert all(t["proposed_by"] == "keywords" and t["label"] == ", ".join(t["keywords"][:3]) for t in real)


def test_cluster_range_and_divers():
    rng = np.random.default_rng(1)
    centers = embed.unit(rng.normal(size=(9, 32)))
    vecs = embed.unit(np.repeat(centers, 15, axis=0) + rng.normal(size=(135, 32)) * 0.15)
    labels, threshold = themes.cluster(vecs)
    lo, hi = themes.theme_range(135)
    assert lo <= len(set(labels.tolist()) - {-1}) <= hi and threshold is not None
    assert themes.cluster(vecs[:4])[0].tolist() == [-1] * 4


def test_json_written_only_on_change(tmp_path):
    path = tmp_path / "x.json"
    assert jsonout.write(path, {"generated": "1", "notes": {"b": [1], "a": [{"z": 1, "y": 2}]}})
    text = path.read_text()
    assert text.index('"a"') < text.index('"b"') and '{"y":2,"z":1}' in text  # sorted, compact inner values
    assert not jsonout.write(path, {"generated": "2", "notes": {"a": [{"y": 2, "z": 1}], "b": [1]}})
    assert path.read_text() == text


def test_outputs_stay_small(vault):
    for i in range(150):
        note(vault, f"notes/fleeting/N{i:03d}.md", f"{TOPICS[i % 4]} " * (i % 7 + 1) + "x" * 200)
    run(vault)
    assert sum((vault / "knowledge" / n).stat().st_size for n in job.OUTPUTS) < 1_000_000


def test_cli_knowledge_no_commit(kvault, monkeypatch):
    monkeypatch.setattr(job, "OllamaEmbedder", FakeEmbedder)
    monkeypatch.setattr(themes, "OllamaLabeler", lambda **kw: FakeLabeler())
    runner = CliRunner()
    out = runner.invoke(cli.app, ["--root", str(kvault), "knowledge", "--no-commit"])
    assert out.exit_code == 0, out.output
    assert "13 notes" in out.output and "knowledge/themes.json (updated)" in out.output
    out = runner.invoke(cli.app, ["--root", str(kvault), "knowledge", "--no-commit"])
    assert out.exit_code == 0 and "nothing to do" in out.output


def test_graph_per_node_limit():
    ns = [notes.Note(f"{i}.md", str(i), "fleeting", [], "") for i in range(6)]
    sims = np.full((6, 6), 0.9)
    g = graph.graph(ns, {}, set(), sims, set(), min_score=0.6, per_node=1)
    assert len(g["edges"]) <= 6 and all(e["kind"] == "similar" for e in g["edges"])


class ScriptedClient:
    """Stands in for the Ollama client: answers in turn; raises when out of answers."""

    def __init__(self, *answers):
        self.answers = list(answers)
        self.prompts = []

    def generate(self, model, prompt):
        self.prompts.append(prompt)
        if not self.answers:
            raise ConnectionError("down")
        return self.answers.pop(0)


def test_labeler_retries_with_titles_then_caches(tmp_path):
    client = ScriptedClient("I can't help with naming this theme because of its content.", "Mythes grecs")
    labeler = themes.OllamaLabeler(client=client, cache_path=tmp_path / "labels.json")
    assert labeler.label(["a", "b"], ["Titre 1", "Titre 2"]) == "Mythes grecs"
    assert "Keywords" in client.prompts[0] and "Keywords" not in client.prompts[1]
    labeler.save()
    again = themes.OllamaLabeler(client=ScriptedClient(), cache_path=tmp_path / "labels.json")
    assert again.label(["a", "b"], ["Titre 1", "Titre 2"]) == "Mythes grecs" and not again.failed
    assert again.label(["c"], ["Autre"]) is None and again.failed  # Ollama down: keyword fallback


def test_querier_cleans_and_falls_back(tmp_path):
    from hyvault.knowledge import papers

    client = ScriptedClient('"Seasonal garden soil study 2023"', "sandpile criticality avalanches")
    q = papers.Querier(client=client, cache_path=tmp_path / "q.json")
    assert q.query({"id": "t01", "label": "Jeux", "keywords": ["jeu"]}, ["Serre"]) == "Seasonal garden soil study"
    assert "Serre" in client.prompts[0]
    note = notes.Note(path="notes/fleeting/Avalanches.md", title="Avalanches", kind="fleeting", tags=[],
                      body="Les **avalanches** de sable près du point critique. " * 20)
    assert q.notes_query([note]) == "sandpile criticality avalanches"
    assert "- Avalanches: Les avalanches de sable" in client.prompts[1] and len(client.prompts[1]) < 800
    assert q.notes_query([]) is None
    assert q.query({"id": "t02", "label": "Autre", "keywords": ["x"]}) is None and q.failed


def test_empty_vault(vault):
    result = run(vault)
    assert load(vault, "themes.json")["themes"] == [] and load(vault, "graph.json")["nodes"] == []
    assert result.stats["notes"] == 0


# ---------------------------------------------------------------- themes made from tags

PROJECT = ("---\ntype: project\ntitle: Vault\nstatus: permanent\narea: other\ncreated: 2026-12-20\nsource: owner\n---\n")


def tag_list(root, *lines, heading="## Thèmes par tag", after=""):
    put(root, "docs/themes.md", PROJECT + f"{heading}\n\nMes thèmes.\n\n" + "\n".join(lines) + f"\n{after}")


@pytest.fixture
def tvault(vault):
    note(vault, "notes/drafts/Papier potager.md", "Semis sous la serre.", ["potager", "tide"], "draft")
    note(vault, "notes/literature/Exemple 2030.md", "Soil and seeds.", ["potager"], "literature")
    note(vault, "notes/fleeting/Idée tide.md", "Le tide.", ["tide"])
    note(vault, "notes/fleeting/Robots.md", "Des robots.", ["contes"])
    note(vault, "notes/fleeting/Matrix.md", "La matrice.", ["contes"])
    note(vault, "notes/personal/Tarte.md", "Cuisine du citron.", ["recette"], "personal")
    note(vault, "notes/fleeting/Seul.md", "Une pensée.", ["perso"])
    return vault


@pytest.mark.parametrize("heading", ["## Thèmes par tag", "## Themes par tag", "### THÈMES PAR TAGS :"])
def test_tag_themes_section(vault, heading):
    tag_list(vault, "- `potager` : Potager et saisons", "- `tide`: Tide", "* contes — Contes",
             "- #langues\u00a0: Langues : notes et mots", "- `seul`", "- `Tide` : encore", "- une phrase sans nom",
             heading=heading, after="\n## Thèmes\n- t03: Regroupement\n\n## Autre\n- `non` : Non\n")
    assert themes.tag_themes(vault) == [
        ("potager", "Potager et saisons"), ("tide", "Tide"), ("contes", "Contes"),
        ("langues", "Langues : notes et mots"), ("seul", "seul")]
    assert themes.overrides(vault) == {"t03": "Regroupement"}  # the two sections are not confused


def test_tag_themes_absent_or_empty(vault):
    assert themes.tag_themes(vault) == []
    tag_list(vault, "- t03: Nom", heading="## Thèmes")
    assert themes.tag_themes(vault) == []
    tag_list(vault)
    assert themes.tag_themes(vault) == []


def test_themes_from_tags(tvault):
    tag_list(tvault, "- `contes` : Contes", "- `potager` : Potager", "- `tide` : Tide",
             "- `recette` : Cuisine", "- `vide` : Rien encore")
    labeler = FakeLabeler()
    result = run(tvault, labeler=labeler)
    found = load(tvault, "themes.json")["themes"]
    assert [(t["id"], t["label"]) for t in found] == [
        ("contes", "Contes"), ("potager", "Potager"), ("tide", "Tide"), ("recette", "Cuisine"),
        ("vide", "Rien encore")]
    by_id = {t["id"]: t for t in found}
    assert all(t["named"] and t["tag"] == t["id"] and t["size"] == len(t["notes"]) for t in found)
    assert by_id["potager"]["notes"] == ["notes/drafts/Papier potager.md", "notes/literature/Exemple 2030.md"]
    assert by_id["tide"]["notes"] == ["notes/drafts/Papier potager.md", "notes/fleeting/Idée tide.md"]  # overlap
    assert by_id["recette"]["notes"] == ["notes/personal/Tarte.md"]
    assert by_id["vide"]["notes"] == [] and not by_id["vide"]["research"]
    assert result.stats["loose"] == 1 and any("'vide'" in w for w in result.warnings)
    theme_of = {n["id"]: n["theme"] for n in load(tvault, "graph.json")["nodes"]}
    assert theme_of["notes/drafts/Papier potager.md"] == "potager"  # first of its themes in the owner's order
    assert theme_of["notes/fleeting/Seul.md"] is None  # no Divers
    assert labeler.calls == []


def test_tag_keywords_come_from_the_notes_of_that_theme_alone(vault):
    for i in range(3):
        note(vault, f"notes/drafts/Commun {i}.md", "Serre serre et ses niveaux.", ["potager", "attention"], "draft")
        note(vault, f"notes/literature/Seul {i}.md", "Stimulation du cortex.", ["attention"], "literature")
        note(vault, f"notes/personal/Tarte {i}.md", "Citron.", ["recette"], "personal")
    tag_list(vault, "- `potager` : Jeux", "- `attention` : Attention")
    run(vault)
    jeu, attention = load(vault, "themes.json")["themes"]
    assert "stimulation" in attention["keywords"] and "serre" not in attention["keywords"]
    assert "serre" in jeu["keywords"]  # nothing of its own: all its notes count


def test_tag_spellings_meet(vault):
    note(vault, "notes/fleeting/A.md", "Un.", ["Écriture"])
    note(vault, "notes/fleeting/B.md", "Deux.", ["ecriture"])
    tag_list(vault, "- `ecriture` : Écriture")
    run(vault)
    assert load(vault, "themes.json")["themes"][0]["size"] == 2


def test_research_flag_of_a_tag():
    def of(*kinds):
        return themes.is_research_tag([notes.Note(f"notes/{k}/{i}.md", str(i), k, [], "") for i, k in enumerate(kinds)])

    assert of("literature", "draft") and of("draft", "reference", *["fleeting"] * 9)
    assert not of(*["fleeting"] * 4)  # ideas alone (tales) do not make a research theme
    assert not of("literature", "fleeting") and not of()
    assert not of("draft", "draft", "personal", "personal", "personal")
    admin = [notes.Note(f"admin/{i}.md", str(i), "reference", [], "") for i in range(3)]
    assert not themes.is_research_tag(admin)


def test_tag_list_and_tags_are_in_the_fingerprint(tvault):
    tag_list(tvault, "- `tide` : Tide", "- `contes` : SF")
    run(tvault)
    assert run(tvault).skipped
    for lines in (["- `contes` : SF", "- `tide` : Tide"], ["- `contes` : SF", "- `tide` : Le tide"]):  # order, name
        tag_list(tvault, *lines)
        assert not run(tvault).skipped
    note(tvault, "notes/fleeting/Seul.md", "Une pensée.", ["tide"])
    assert not run(tvault).skipped
    assert "notes/fleeting/Seul.md" in load(tvault, "themes.json")["themes"][1]["notes"]


def test_back_to_clusters_without_the_section(kvault):
    note(kvault, "notes/personal/Cuisine 1.md", "Tarte au citron, cuisine du dimanche.", ["recette"], "personal")
    for i in range(2, 5):
        note(kvault, f"notes/personal/Cuisine {i}.md", "Cuisine au beurre.", ["recette"], "personal")
    tag_list(kvault, "- `recette` : Cuisine")
    run(kvault)
    assert [t["id"] for t in load(kvault, "themes.json")["themes"]] == ["recette"]
    tag_list(kvault, "- t02: Deux", heading="## Thèmes")
    run(kvault)
    ids = [t["id"] for t in load(kvault, "themes.json")["themes"]]
    assert ids == ["t00", "t03", "t04", "t05"]  # the tag does not become a cluster's id; t02 stays reserved


def test_cli_counts_notes_without_a_theme(tvault, monkeypatch):
    monkeypatch.setattr(job, "OllamaEmbedder", FakeEmbedder)
    tag_list(tvault, "- `tide` : Tide")
    out = CliRunner().invoke(cli.app, ["--root", str(tvault), "knowledge", "--no-commit"])
    assert out.exit_code == 0 and "1 themes + 5 notes in none" in out.output, out.output


def test_queries_leave_out_a_slug_tag():
    from hyvault.knowledge import papers

    class Silent:
        def query(self, *a): return None
        def notes_query(self, *a): return None

    theme = {"id": "jeu-plein-air", "tag": "jeu-plein-air", "keywords": ["game", "jeu-plein-air", "serre", "soil", "video"]}
    assert papers.theme_queries(theme, [], Silent()) == ["game serre soil video"]
    assert papers.theme_queries({"tag": "tide", "keywords": ["tide", "game"]}, [], Silent()) == ["tide game"]
