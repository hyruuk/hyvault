"""Zotero reading, `vault lit`, and paper suggestions (OpenAlex responses are fixtures; no network)."""

import hashlib
import json
import sqlite3
from datetime import date

import httpx
import numpy as np
import pytest
from typer.testing import CliRunner

from conftest import put
from hyvault import check, cli, core, lit, zotero
from hyvault.core import VaultError
from hyvault.knowledge import papers


# ---------------------------------------------------------------- a tiny Zotero database

FIELD_NAMES = ["title", "date", "DOI", "url", "abstractNote", "extra", "publicationTitle", "repository"]
ITEMS = [
    # itemID, key, type, library, fields, creators (first, last), tags
    (1, "AAAA1111", "journalArticle", 1,
     {"title": "The gardener's notebook: tide in the rain", "date": "2023-05-12 2023-05-12",
      "DOI": "10.1234/GARDENER.2023", "publicationTitle": "Garden Studies",
      "abstractNote": "We watched people weeding."},
     [("Ada", "Rivera"), ("Noor", "Petit")], ["soil", "Kitchen Gardens"]),
    (2, "BBBB2222", "preprint", 1,
     {"title": "On the emergence of criticality", "date": "2021-00-00 2021",
      "extra": "DOI: 10.5555/crit.21\nsomething: else", "repository": "bioRxiv"},
     [("Éloïse", "Saint-Éloi")], []),
    (3, "CCCC3333", "attachment", 1, {"title": "Full Text PDF"}, [], []),
    (4, "DDDD4444", "journalArticle", 1, {"title": "Deleted paper", "DOI": "10.9/deleted"}, [("A", "Gone")], []),
    (5, "EEEE5555", "journalArticle", 2,
     {"title": "The gardener's notebook: tide in the rain", "date": "2023", "DOI": "10.1234/gardener.2023"},
     [("Ada", "Rivera")], []),
    (6, "FFFF6666", "journalArticle", 2, {"title": "A group-only paper", "date": "2020", "DOI": "10.7/group"},
     [("Ada", "Moss")], []),
]


def make_zotero(path):
    db = sqlite3.connect(path)
    db.executescript("""
        CREATE TABLE libraries (libraryID INTEGER PRIMARY KEY, type TEXT NOT NULL, editable INT NOT NULL,
            filesEditable INT NOT NULL, version INT NOT NULL DEFAULT 0, storageVersion INT NOT NULL DEFAULT 0,
            lastSync INT NOT NULL DEFAULT 0, archived INT NOT NULL DEFAULT 0, isAdmin INT NOT NULL DEFAULT 0);
        CREATE TABLE groups (groupID INTEGER PRIMARY KEY, libraryID INT NOT NULL UNIQUE, name TEXT NOT NULL,
            description TEXT NOT NULL, version INT NOT NULL);
        CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT, templateItemTypeID INT, display INT DEFAULT 1);
        CREATE TABLE itemTypesCombined (itemTypeID INT NOT NULL, typeName TEXT NOT NULL, display INT DEFAULT 1 NOT NULL,
            custom INT NOT NULL, PRIMARY KEY (itemTypeID));
        CREATE TABLE fields (fieldID INTEGER PRIMARY KEY, fieldName TEXT, fieldFormatID INT);
        CREATE TABLE fieldsCombined (fieldID INT NOT NULL, fieldName TEXT NOT NULL, label TEXT, fieldFormatID INT,
            custom INT NOT NULL, PRIMARY KEY (fieldID));
        CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INT NOT NULL, dateAdded TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            dateModified TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, clientDateModified TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            libraryID INT NOT NULL, key TEXT NOT NULL, version INT NOT NULL DEFAULT 0, synced INT NOT NULL DEFAULT 0,
            UNIQUE (libraryID, key));
        CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value UNIQUE);
        CREATE TABLE itemData (itemID INT, fieldID INT, valueID, PRIMARY KEY (itemID, fieldID));
        CREATE TABLE creators (creatorID INTEGER PRIMARY KEY, firstName TEXT, lastName TEXT, fieldMode INT,
            UNIQUE (lastName, firstName, fieldMode));
        CREATE TABLE creatorTypes (creatorTypeID INTEGER PRIMARY KEY, creatorType TEXT);
        CREATE TABLE itemCreators (itemID INT NOT NULL, creatorID INT NOT NULL, creatorTypeID INT NOT NULL DEFAULT 1,
            orderIndex INT NOT NULL DEFAULT 0, PRIMARY KEY (itemID, creatorID, creatorTypeID, orderIndex),
            UNIQUE (itemID, orderIndex));
        CREATE TABLE tags (tagID INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
        CREATE TABLE itemTags (itemID INT NOT NULL, tagID INT NOT NULL, type INT NOT NULL, PRIMARY KEY (itemID, tagID));
        CREATE TABLE deletedItems (itemID INTEGER PRIMARY KEY, dateDeleted DEFAULT CURRENT_TIMESTAMP NOT NULL);
        INSERT INTO libraries (libraryID, type, editable, filesEditable) VALUES (1, 'user', 1, 1), (2, 'group', 1, 1);
        INSERT INTO groups VALUES (4242, 2, 'Lab', '', 0);
        INSERT INTO creatorTypes VALUES (1, 'author');
        INSERT INTO deletedItems (itemID) VALUES (4);
    """)
    types = sorted({t for _, _, t, *_ in ITEMS})
    for i, t in enumerate(types, 1):
        db.execute("INSERT INTO itemTypes VALUES (?, ?, NULL, 1)", (i, t))
        db.execute("INSERT INTO itemTypesCombined VALUES (?, ?, 1, 0)", (i, t))
    for i, f in enumerate(FIELD_NAMES, 1):
        db.execute("INSERT INTO fields VALUES (?, ?, NULL)", (i, f))
        db.execute("INSERT INTO fieldsCombined VALUES (?, ?, NULL, NULL, 0)", (i, f))
    values, creators, tags = {}, {}, {}
    for item_id, key, type_name, library, fields, people, item_tags in ITEMS:
        db.execute("INSERT INTO items (itemID, itemTypeID, libraryID, key) VALUES (?, ?, ?, ?)",
                   (item_id, types.index(type_name) + 1, library, key))
        for name, value in fields.items():
            if value not in values:
                values[value] = len(values) + 1
                db.execute("INSERT INTO itemDataValues VALUES (?, ?)", (values[value], value))
            db.execute("INSERT INTO itemData VALUES (?, ?, ?)", (item_id, FIELD_NAMES.index(name) + 1, values[value]))
        for order, person in enumerate(people):
            if person not in creators:
                creators[person] = len(creators) + 1
                db.execute("INSERT INTO creators VALUES (?, ?, ?, 0)", (creators[person], *person))
            db.execute("INSERT INTO itemCreators VALUES (?, ?, 1, ?)", (item_id, creators[person], order))
        for tag in item_tags:
            if tag not in tags:
                tags[tag] = len(tags) + 1
                db.execute("INSERT INTO tags VALUES (?, ?)", (tags[tag], tag))
            db.execute("INSERT INTO itemTags VALUES (?, ?, 0)", (item_id, tags[tag]))
    db.commit()
    db.close()
    return path


@pytest.fixture
def zdb(tmp_path):
    (tmp_path / "zotero").mkdir()
    return make_zotero(tmp_path / "zotero" / "zotero.sqlite")


# ---------------------------------------------------------------- zotero

def test_citekey():
    assert zotero.citekey("Rivera", "2023", "The gardener's notebook") == "rivera2023gardener"
    assert zotero.citekey("Saint-Éloi", "2021", "On the emergence of criticality") == "sainteloi2021emergence"
    assert zotero.citekey("Dupont", "2020", "Le tide et l'attention") == "dupont2020tide"
    assert zotero.citekey("", None, "") == ""


def test_load_items(zdb):
    refs = {r.zotero_key: r for r in zotero.load(zdb)}
    assert set(refs) == {"AAAA1111", "BBBB2222", "EEEE5555", "FFFF6666"}  # no attachment, no trashed item
    a = refs["AAAA1111"]
    assert a.doi == "10.1234/gardener.2023" and a.year == "2023" and a.venue == "Garden Studies"
    assert a.authors == [("Ada", "Rivera"), ("Noor", "Petit")] and a.tags == ["Kitchen Gardens", "soil"]
    assert a.citekey == "rivera2023gardener" and a.zotero_link == "zotero://select/library/items/AAAA1111"
    b = refs["BBBB2222"]
    assert b.doi == "10.5555/crit.21" and b.year == "2021" and b.venue == "bioRxiv"  # DOI from `extra`
    assert refs["FFFF6666"].zotero_link == "zotero://select/groups/4242/items/FFFF6666"


def test_find(zdb):
    refs = zotero.load(zdb)
    assert {r.zotero_key for r in zotero.find(refs, "https://doi.org/10.1234/Gardener.2023")} == {"AAAA1111", "EEEE5555"}
    assert [r.zotero_key for r in zotero.find(refs, "sainteloi2021emergence")] == ["BBBB2222"]
    assert [r.zotero_key for r in zotero.find(refs, "criticality EMERGENCE")] == ["BBBB2222"]
    assert zotero.find(refs, "nothing like this") == []


def test_snapshot_copies_and_never_touches_the_original(zdb, vault):
    before = zdb.read_bytes()
    copy = zotero.snapshot(vault, zdb)
    assert copy == vault / ".cache" / "zotero.sqlite" and copy.read_bytes() == before
    conn = zotero.connect(copy)
    with pytest.raises(sqlite3.OperationalError):
        conn.execute("DELETE FROM items")  # read-only
    assert zotero.snapshot(vault, zdb) == copy and zdb.read_bytes() == before
    assert zotero.snapshot(vault, zdb.parent / "missing.sqlite") is None


# ---------------------------------------------------------------- vault lit

def test_lit_creates_a_valid_note(vault, zdb):
    path, warnings = lit.lit(vault, "10.1234/gardener.2023", zotero_db=zdb, commit=False)
    assert path == vault / "notes/literature/Rivera 2023 The gardener's notebook tide in the rain.md"
    item = core.read_item(path)
    assert item.meta == {
        "type": "note", "kind": "literature", "id": "20261220081530", "created": "2026-12-20T08:15",
        "source": "code@testhost", "tags": ["kitchen-gardens", "soil"], "citekey": "rivera2023gardener",
        "doi": "10.1234/gardener.2023", "url": "https://doi.org/10.1234/gardener.2023",
        "zotero": "zotero://select/library/items/AAAA1111",  # the personal copy wins over the group one
    }
    assert "Ada Rivera, Noor Petit" in item.body and "Garden Studies" in item.body and "2023" in item.body
    assert "We watched people weeding." in item.body
    assert item.body.rstrip().endswith("## Notes\n\n## Liens")
    assert not check.run(vault).errors
    with pytest.raises(VaultError, match="already exists"):
        lit.lit(vault, "rivera2023gardener", zotero_db=zdb, commit=False)


def test_lit_ambiguous_and_unknown(vault, zdb):
    with pytest.raises(VaultError, match="3 Zotero items match 'the'"):
        lit.lit(vault, "the", zotero_db=zdb, commit=False)
    with pytest.raises(VaultError, match="give a DOI"):
        lit.lit(vault, "inconnu au bataillon", zotero_db=zdb, commit=False)


class FakeApi:
    def __init__(self, works=None, by_doi=None):
        self.works = works or []
        self.doi = by_doi
        self.queries = []
        self.requests = 0

    def search(self, query, since):
        self.queries.append((query, since))
        self.requests += 1
        return self.works if "tide" in query else []

    def by_doi(self, doi):
        self.requests += 1
        return self.doi

    def links(self, doi):
        self.requests += 1
        self.seeds = getattr(self, "seeds", []) + [doi]
        return {"10.1000/seed": ["W77", "W78", "W111"]}.get(doi, [])

    def by_ids(self, ids, since):
        self.requests += 1
        self.ids = getattr(self, "ids", []) + [list(ids)]
        return [w for w in SEEDED + [WORK] if papers.short_id(w["id"]) in ids]


WORK = {
    "id": "https://openalex.org/W111",
    "doi": "https://doi.org/10.1000/NEW",
    "title": "Tide and attention in rhythm games",
    "publication_year": 2025,
    "cited_by_count": 12,
    "authorships": [{"author": {"display_name": n}} for n in ["Ana Lima", "Bo Chen", "Cy Dorn", "Di Eve"]],
    "primary_location": {"source": {"display_name": "J. Tides"}, "landing_page_url": "https://x"},
    "abstract_inverted_index": {"Tide": [0], "is": [1, 5], "fun": [2], "and": [3], "attention": [4], "costly.": [6]},
    "type": "article",
}


def test_lit_falls_back_to_openalex_for_a_doi(vault, zdb):
    path, _ = lit.lit(vault, "10.1000/new", zotero_db=zdb, api=FakeApi(by_doi=WORK), commit=False)
    item = core.read_item(path)
    assert path.name == "Lima 2025 Tide and attention in rhythm games.md"
    assert item.meta["citekey"] == "lima2025tide" and item.meta["doi"] == "10.1000/new" and "zotero" not in item.meta
    assert "Tide is fun and attention is costly." in item.body
    assert not check.run(vault).errors


def test_lit_cli(vault, zdb):
    out = CliRunner().invoke(cli.app, ["--root", str(vault), "lit", "criticality", "--zotero", str(zdb), "--no-commit"])
    assert out.exit_code == 0, out.output
    assert "notes/literature/Saint-Éloi 2021 On the emergence of criticality.md (written)" in out.output


# ---------------------------------------------------------------- papers

def test_abstract_reconstruction():
    assert papers.abstract({"b": [1], "a": [0, 2]}) == "a b a"
    assert papers.abstract(None) == ""
    assert papers.shorten("mot " * 300, 50).endswith("…") and len(papers.shorten("mot " * 300, 50)) <= 50


def test_paper_fields():
    p = papers.paper(WORK)
    assert p == {
        "title": "Tide and attention in rhythm games", "authors": ["Ana Lima", "Bo Chen", "Cy Dorn"],
        "year": 2025, "venue": "J. Tides", "doi": "10.1000/new", "url": "https://doi.org/10.1000/new",
        "cited_by": 12, "abstract": "Tide is fun and attention is costly.", "openalex_id": "W111",
    }


def test_candidates_skip_known_duplicates_and_missing_abstracts():
    works = [dict(WORK, id=f"https://openalex.org/W{i}", doi=f"https://doi.org/10.1000/{i}", title=f"Paper {i}")
             for i in range(5)]
    works.append(dict(WORK, id="https://openalex.org/W9", doi=None, title="PAPER 4."))  # same title as W4
    works.append(dict(WORK, id="https://openalex.org/W8", doi=None, title="No abstract", abstract_inverted_index=None))
    works.append(works[3])  # found by two queries
    found, texts = papers.candidates(works, dois={"10.1000/0", "10.1000/1"}, titles={"paper 2"})
    assert [p["openalex_id"] for p in found] == ["W3", "W4"]
    assert texts[0] == "Paper 3\n\nTide is fun and attention is costly."


def test_bonus_is_small_and_prefers_cited_recent():
    assert papers.bonus(500, 2026, 2026) == pytest.approx(papers.CITATION_BONUS + papers.RECENCY_BONUS)
    assert papers.bonus(500, 2024, 2026) > papers.bonus(0, 2024, 2026)
    assert papers.bonus(10, 2026, 2026) > papers.bonus(10, 2021, 2026)
    assert papers.bonus(100_000, 2026, 2026) <= 0.05


def test_tidy_query():
    assert papers.tidy_query('"Sleep Oscillations Journal Articles 2022"\n\nor ...') == "Sleep Oscillations"
    assert papers.tidy_query("x") is None
    assert papers.tidy_query("Here are two possible search queries") is None


# ---------------------------------------------------------------- re-ranking (made-up vectors)

def vec(*xs):
    v = np.array(xs + (0.0,) * (6 - len(xs)), dtype=np.float32)
    return v / np.linalg.norm(v)


def entry(i, cited_by=0, year=2024):
    return {"title": f"P{i}", "openalex_id": f"W{i}", "cited_by": cited_by, "year": year}


NOTE_VECTORS = np.stack([vec(1, 0.2), vec(0.2, 1)])  # two notes of one theme
NOTE_TITLES = ["Tide in games", "Attention lapses"]


def test_rank_orders_by_fit_drops_below_floor_and_says_why():
    found = [entry(0), entry(1), entry(2), entry(3)]
    vectors = np.stack([
        vec(1, 0.3, 0.3),  # near the first note
        vec(1, 0.9),  # near the centroid, between both notes: the best fit
        vec(0, 0, 1),  # unrelated
        vec(0.3, 1, 0, 0.4),  # near the second note, a bit off
    ])
    ranked = papers.rank(found, vectors, NOTE_VECTORS, NOTE_TITLES, this_year=2026, lam=1.0)
    assert [p["openalex_id"] for p in ranked] == ["W1", "W0", "W3"]  # W2 is under the floor
    assert [p["why"] for p in ranked] == ["Tide in games", "Tide in games", "Attention lapses"]
    assert ranked[0]["score"] > ranked[1]["score"] > ranked[2]["score"]
    assert all(set(entry(0)) < set(p) for p in ranked)
    strict = papers.rank(found, vectors, NOTE_VECTORS, NOTE_TITLES, this_year=2026, floor=0.92)
    assert [p["openalex_id"] for p in strict] == ["W1"]


def test_rank_bonus_only_breaks_near_ties():
    found = [entry(0, cited_by=0, year=2021), entry(1, cited_by=900, year=2026), entry(2, cited_by=900, year=2026)]
    vectors = np.stack([vec(1, 1), vec(1, 1, 0.02), vec(1, 0.1, 0.6)])
    ranked = papers.rank(found, vectors, NOTE_VECTORS, NOTE_TITLES, this_year=2026, lam=1.0)
    assert [p["openalex_id"] for p in ranked] == ["W1", "W0", "W2"]


def test_mmr_keeps_near_duplicates_apart():
    found = [entry(0), entry(1), entry(2)]
    vectors = np.stack([vec(1, 1), vec(1, 1, 0.05), vec(1, 0.3, 0, 0.3)])  # W1 is W0 again
    plain = papers.rank(found, vectors, NOTE_VECTORS, NOTE_TITLES, this_year=2026, keep=2, lam=1.0)
    assert [p["openalex_id"] for p in plain] == ["W0", "W1"]
    diverse = papers.rank(found, vectors, NOTE_VECTORS, NOTE_TITLES, this_year=2026, keep=2)
    assert [p["openalex_id"] for p in diverse] == ["W0", "W2"]
    assert papers.mmr(np.array([0.9, 0.8]), np.stack([vec(1), vec(0, 1)]), keep=5) == [0, 1]
    assert papers.rank([], np.zeros((0, 6)), NOTE_VECTORS, NOTE_TITLES, this_year=2026) == []


def test_research_themes_by_kind_of_notes():
    kinds = {"notes/fleeting/A.md": "fleeting", "notes/drafts/B.md": "draft", "notes/personal/C.md": "personal",
             "notes/personal/D.md": "personal", "notes/personal/E.md": "personal", "admin/Impots.md": "reference",
             "notes/literature/F.md": "literature"}
    theme = lambda *notes, id="t01": {"id": id, "notes": list(notes)}
    assert papers.is_research(theme("notes/fleeting/A.md", "notes/personal/C.md"), kinds)  # half
    assert not papers.is_research(theme("notes/fleeting/A.md", "notes/personal/C.md", "notes/personal/D.md"), kinds)
    assert not papers.is_research(theme("notes/personal/C.md", "notes/personal/D.md", "notes/personal/E.md"), kinds)
    assert not papers.is_research(theme("admin/Impots.md", "notes/personal/C.md", "notes/fleeting/A.md"), kinds)
    assert not papers.is_research(theme("notes/fleeting/Gone.md", "notes/personal/C.md"), kinds)  # unknown note
    assert not papers.is_research(theme("notes/fleeting/A.md", id="t00"), kinds)  # Divers
    assert papers.research_notes(theme("notes/drafts/B.md", "notes/personal/C.md", "notes/literature/F.md"),
                                 kinds) == ["notes/drafts/B.md", "notes/literature/F.md"]


# ---------------------------------------------------------------- the whole run (fixtures, no network)

AXES = ["tide", "attention", "emergence", "citron", "dyslexia"]


class AxisEmbedder:
    """One axis per word of AXES found in the text, plus a little hash noise."""

    model = "fake-embed"

    def __init__(self):
        self.texts = []

    def embed(self, texts):
        self.texts += texts
        out = []
        for text in texts:
            low = text.lower()
            v = np.array([low.count(w) for w in AXES] + [0.0], dtype=np.float32)
            seed = int(hashlib.sha256(text.encode()).hexdigest()[:8], 16)
            v += np.random.default_rng(seed).random(len(v)).astype(np.float32) * 0.05
            if not v[:-1].any():
                v[-1] = 1
            out.append(v)
        return np.array(out)


class FixedQuerier:
    failed = False

    def __init__(self):
        self.titles = []

    def query(self, theme, titles=()):
        return {"t01": "tide attention rhythm games"}.get(theme["id"])

    def notes_query(self, notes):
        self.titles.append([n.title for n in notes])
        return "tide games" if {"A", "B"} & {n.title for n in notes} else None

    def save(self):
        pass


def inverted(text):
    out = {}
    for i, w in enumerate(text.split()):
        out.setdefault(w, []).append(i)
    return out


def note_file(root, rel, kind, body):
    put(root, rel, f"---\ntype: note\nkind: {kind}\nid: \"20261220081500\"\ncreated: 2026-12-20T08:15\n"
                   f"source: owner\n---\n{body}\n")


def write_themes(root):
    note_file(root, "notes/fleeting/A.md", "fleeting", "Tide and attention while playing.")
    note_file(root, "notes/drafts/B.md", "draft", "Tide, tide states and attention in rhythm games.")
    note_file(root, "notes/personal/B2.md", "personal", "Tide de vacances.")
    note_file(root, "notes/personal/C.md", "personal", "Tarte au citron.")
    note_file(root, "notes/personal/D.md", "personal", "Citron et sucre.")
    note_file(root, "notes/permanent/E.md", "permanent", "Emergence and criticality.")
    note_file(root, "notes/fleeting/E2.md", "fleeting", "Emergence in neural avalanches.")
    note_file(root, "admin/F.md", "reference", "Emergence des impôts.")
    note_file(root, "notes/personal/G.md", "personal", "Emergence du printemps.")
    themes = [
        {"id": "t01", "label": "Tide", "keywords": ["tide", "attention"],
         "notes": ["notes/fleeting/A.md", "notes/drafts/B.md", "notes/personal/B2.md"]},
        {"id": "t02", "label": "Cuisine", "keywords": ["citron"], "notes": ["notes/personal/C.md", "notes/personal/D.md"]},
        {"id": "t03", "label": "Emergence", "keywords": ["emergence", "criticality", "avalanches", "cortex", "x"],
         "notes": ["notes/permanent/E.md", "notes/fleeting/E2.md", "admin/F.md", "notes/personal/G.md"]},
        {"id": "t00", "label": "Divers", "keywords": ["misc"], "notes": ["notes/fleeting/H.md"]},
    ]
    put(root, "knowledge/themes.json", json.dumps({"generated": "x", "themes": themes}))


OPENALEX = [  # what a search for "tide ..." returns, by OpenAlex relevance
    dict(WORK, id="https://openalex.org/W1", doi="https://doi.org/10.1000/dys", cited_by_count=400,
         title="Games for dyslexia rehabilitation", abstract_inverted_index=inverted("Dyslexia dyslexia games.")),
    dict(WORK, id="https://openalex.org/W2", doi="https://doi.org/10.1234/gardener.2023", title="In Zotero"),
    dict(WORK, id="https://openalex.org/W3", doi="https://doi.org/10.1000/lit", title="Has a literature note"),
    dict(WORK, id="https://openalex.org/W4", doi=None, title="The gardener's notebook: tide in the rain"),
    dict(WORK, id="https://openalex.org/W5", doi="https://doi.org/10.1000/five", title="Attention lapses",
         cited_by_count=0, abstract_inverted_index=inverted("Attention and tide, attention lapses.")),
    dict(WORK, id="https://openalex.org/W6", doi="https://doi.org/10.1000/six", title="No abstract",
         abstract_inverted_index=None),
    dict(WORK, id="https://openalex.org/W7", doi="https://doi.org/10.1000/seven", title="Emergence of tide",
         abstract_inverted_index=inverted("Emergence emergence emergence and tide.")),
    WORK,
]


def test_papers_run_ranks_by_fit(vault, zdb):
    write_themes(vault)
    put(vault, "notes/literature/Lit.md", "---\ntype: note\nkind: literature\ncreated: 2026-12-20T08:15\n"
                                          "source: owner\ndoi: https://doi.org/10.1000/LIT\n---\n")
    api, querier, embedder = FakeApi(OPENALEX), FixedQuerier(), AxisEmbedder()
    result = papers.run(vault, api=api, zotero_db=zdb, today=date(2026, 12, 20), querier=querier, embedder=embedder)
    data = json.loads((vault / "knowledge/papers.json").read_text())
    assert set(data["by_theme"]) == {"t01"}  # t03 found nothing; no query for personal themes or Divers
    assert set(data["queries"]) == {"t01", "t03"}
    picked = data["by_theme"]["t01"]
    # Dyslexia and emergence are off the theme; known papers and the one without abstract are skipped.
    assert [p["openalex_id"] for p in picked] == ["W111", "W5"]
    assert all(p["why"] in {"A", "B"} and 0 < p["score"] < 1.1 for p in picked)
    assert data["queries"]["t01"] == "tide attention rhythm games ; tide attention ; tide games"
    assert data["queries"]["t03"] == "emergence criticality avalanches cortex"
    assert querier.titles[0] == ["B", "A"] or querier.titles[0] == ["A", "B"]  # personal note B2 left out
    assert sorted(querier.titles[1]) == ["E", "E2"]  # admin/ and personal notes do not count
    assert api.queries[0][1] == date(2020, 12, 20)
    narrowed = [q for q, _ in api.queries if q.startswith("emergence")]
    assert narrowed == ["emergence criticality avalanches cortex", "emergence criticality avalanches",
                        "emergence criticality"]  # shortened while nothing comes back
    assert result.written and result.stats["papers"] == 2
    embedded_once = len(embedder.texts)
    again_embedder = AxisEmbedder()
    again = papers.run(vault, api=FakeApi(OPENALEX), zotero_db=zdb, today=date(2026, 12, 20),
                       querier=FixedQuerier(), embedder=again_embedder)
    assert again.written == []  # same suggestions: file untouched
    assert not any(t.startswith("Attention lapses") for t in again_embedder.texts)  # paper vectors cached
    assert len(again_embedder.texts) < embedded_once


SEEDED = [
    dict(WORK, id="https://openalex.org/W77", doi="https://doi.org/10.1000/77", title="Tide states in drummers",
         abstract_inverted_index=inverted("Tide and attention in drummers, tide tide.")),
    dict(WORK, id="https://openalex.org/W78", doi="https://doi.org/10.1000/78", title="Lemon tarts",
         abstract_inverted_index=inverted("Citron citron citron.")),
]


def test_papers_run_uses_works_related_to_literature_notes(vault, zdb):
    write_themes(vault)
    note_file(vault, "notes/literature/Seed.md", "literature", "Tide and attention, a classic.")
    put(vault, "notes/literature/Seed.md", (vault / "notes/literature/Seed.md").read_text().replace(
        "source: owner\n", "source: owner\ndoi: 10.1000/SEED\n"))
    data = json.loads((vault / "knowledge/themes.json").read_text())
    data["themes"][0]["notes"].append("notes/literature/Seed.md")
    put(vault, "knowledge/themes.json", json.dumps(data))
    api = FakeApi([])  # the searches find nothing
    result = papers.run(vault, api=api, zotero_db=zdb, today=date(2026, 12, 20), querier=FixedQuerier(),
                        embedder=AxisEmbedder())
    picked = json.loads((vault / "knowledge/papers.json").read_text())["by_theme"]["t01"]
    assert api.seeds == ["10.1000/seed"] and api.ids == [["W77", "W78", "W111"]]
    assert [p["openalex_id"] for p in picked] == ["W111", "W77"]  # lemon tarts are off the theme
    assert result.stats["seeds"] == 1


def test_dismissed_papers_are_skipped(vault, zdb):
    put(vault, "knowledge/refused.json", json.dumps({
        "pairs": [["notes/fleeting/A.md", "notes/drafts/B.md"]],
        "papers": ["https://doi.org/10.1000/FIVE", "https://openalex.org/w111", 3, "pas un identifiant"],
    }))
    assert papers.refused_papers(vault) == {"10.1000/five", "W111"}
    write_themes(vault)
    result = papers.run(vault, api=FakeApi(OPENALEX), zotero_db=zdb, today=date(2026, 12, 20),
                        querier=FixedQuerier(), embedder=AxisEmbedder())
    data = json.loads((vault / "knowledge/papers.json").read_text())
    kept = {p["openalex_id"] for p in data["by_theme"].get("t01", [])}
    assert kept and not kept & {"W111", "W5"} and result.stats["refused"] == 2
    assert json.loads((vault / "knowledge/refused.json").read_text())["pairs"]  # untouched


def test_papers_skip_themes_marked_personal(vault, zdb):
    write_themes(vault)
    data = json.loads((vault / "knowledge/themes.json").read_text())
    data["themes"][0]["research"] = False
    put(vault, "knowledge/themes.json", json.dumps(data))
    api = FakeApi(OPENALEX)
    papers.run(vault, api=api, zotero_db=zdb, today=date(2026, 12, 20), querier=FixedQuerier(),
               embedder=AxisEmbedder())
    assert not any("tide" in q for q, _ in api.queries)


@pytest.mark.parametrize("shared, first", [("notes/fleeting/A.md", "B"), ("notes/drafts/B.md", "A")])
def test_queries_start_from_the_notes_a_tag_theme_shares_least(vault, zdb, shared, first):
    write_themes(vault)
    themes = [{"id": "tide", "tag": "tide", "label": "Tide", "keywords": ["tide", "game"], "research": True,
               "notes": ["notes/fleeting/A.md", "notes/drafts/B.md"]},
              {"id": "attention-lente", "tag": "attention-lente", "label": "Attention", "keywords": ["attention", "x"],
               "research": True, "notes": [shared]}]
    put(vault, "knowledge/themes.json", json.dumps({"themes": themes}))
    querier = FixedQuerier()
    papers.run(vault, api=FakeApi(OPENALEX), zotero_db=zdb, today=date(2026, 12, 20), querier=querier,
               embedder=AxisEmbedder())
    assert querier.titles[0][0] == first
    data = json.loads((vault / "knowledge/papers.json").read_text())
    assert set(data["queries"]) == {"tide", "attention-lente"} and data["by_theme"]["tide"]


def test_openalex_links_and_ids():
    seen = []

    def handler(request):
        seen.append(request)
        if "/doi:" in request.url.path:
            return httpx.Response(200, json={"id": "https://openalex.org/W1",
                                             "related_works": ["https://openalex.org/W2"],
                                             "referenced_works": ["https://openalex.org/W3"]})
        return httpx.Response(200, json={"results": [WORK]})

    api = papers.OpenAlex(client=httpx.Client(transport=httpx.MockTransport(handler)), sleep=lambda s: None)
    assert api.links("10.1000/x") == ["W2", "W3"]
    assert seen[0].url.params["select"] == "id,related_works,referenced_works"
    assert api.by_ids([f"W{i}" for i in range(60)], date(2020, 12, 20)) == [WORK, WORK]  # two pages of 50
    assert seen[1].url.params["filter"].startswith("openalex:W0|W1|") and \
        seen[1].url.params["filter"].endswith(",from_publication_date:2020-12-20,type:article|preprint,language:en")


def test_openalex_cache_budget_and_key(tmp_path, monkeypatch):
    seen = []

    def handler(request):
        seen.append(request)
        if request.url.params.get("search") == "spent":
            return httpx.Response(429, headers={"retry-after": "18000"}, json={"reason": "daily_budget"})
        return httpx.Response(200, json={"results": [WORK]})

    real = httpx.Client
    monkeypatch.setattr(papers.httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    monkeypatch.setenv("OPENALEX_API_KEY", "k-123")
    cache = tmp_path / "openalex.json"
    api = papers.OpenAlex(sleep=lambda s: None, cache_path=cache, today=date(2026, 12, 20))
    assert api.search("tide", date(2020, 12, 20)) == [WORK] == api.search("tide", date(2020, 12, 20))
    assert len(seen) == 1 and seen[0].headers["Authorization"] == "Bearer k-123"
    assert "k-123" not in str(seen[0].url)
    with pytest.raises(VaultError, match="budget spent; retry after 300 min"):
        api.search("spent", date(2020, 12, 20))
    assert len(seen) == 2  # no retries once the daily budget is spent
    api.save()
    assert "k-123" not in cache.read_text()
    again = papers.OpenAlex(sleep=lambda s: None, cache_path=cache, today=date(2026, 12, 25))
    assert again.search("tide", date(2020, 12, 20)) == [WORK] and len(seen) == 2  # cached for 6 days
    later = papers.OpenAlex(sleep=lambda s: None, cache_path=cache, today=date(2026, 12, 26))
    assert later.search("tide", date(2020, 12, 20)) == [WORK] and len(seen) == 3


class BrokeApi(FakeApi):
    def search(self, query, since):
        raise VaultError("OpenAlex request failed: HTTP 429 (budget spent; retry after 300 min)")


def test_papers_keep_last_suggestions_when_openalex_refuses(vault, zdb):
    write_themes(vault)
    papers.run(vault, api=FakeApi(OPENALEX), zotero_db=zdb, today=date(2026, 12, 20), querier=FixedQuerier(),
               embedder=AxisEmbedder())
    before = json.loads((vault / "knowledge/papers.json").read_text())
    result = papers.run(vault, api=BrokeApi(), zotero_db=zdb, today=date(2026, 12, 27), querier=FixedQuerier(),
                        embedder=AxisEmbedder())
    assert result.written == [] and any("budget spent" in w for w in result.warnings)
    assert json.loads((vault / "knowledge/papers.json").read_text())["by_theme"] == before["by_theme"]


def test_papers_needs_themes(vault):
    with pytest.raises(VaultError, match="vault knowledge"):
        papers.run(vault, api=FakeApi())


def test_openalex_client_is_polite_and_retries():
    seen = []

    def handler(request):
        seen.append(request)
        if len(seen) < 3:
            return httpx.Response(429 if len(seen) == 1 else 503)
        return httpx.Response(200, json={"results": [WORK]})

    client = httpx.Client(transport=httpx.MockTransport(handler), headers={"User-Agent": papers.USER_AGENT})
    sleeps = []
    api = papers.OpenAlex(client=client, sleep=sleeps.append)
    assert api.search("tide attention", date(2021, 12, 20)) == [WORK]
    assert len(seen) == 3 and sleeps[:1] and max(sleeps) <= 30
    request = seen[-1]
    assert request.headers["User-Agent"] == "hyvault"  # no name, no address
    assert "mailto" not in str(request.url) and "@" not in str(request.url) and "email" not in str(request.url)
    assert request.url.params["filter"] == "from_publication_date:2021-12-20,type:article|preprint,language:en"
    assert request.url.params["sort"] == "relevance_score:desc" and request.url.params["per-page"] == "25"


def test_openalex_client_gives_up():
    client = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500)))
    api = papers.OpenAlex(client=client, sleep=lambda s: None, retries=2)
    with pytest.raises(VaultError, match="HTTP 500"):
        api.search("x", date(2021, 1, 1))
    assert api.requests == 3
    missing = papers.OpenAlex(client=httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(404))))
    assert missing.by_doi("10.1000/none") is None
