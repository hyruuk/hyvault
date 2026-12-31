"""`hyvault map`: map/, generated pages that link the vault's files together.

Plain Markdown and relative links only, so any program that renders Markdown can follow them. The pages print
titles, dates and states, never the text of a note or of a journal day. Their words are in texts.py.
"""

from __future__ import annotations

import hashlib
import json
import posixpath
import re
import subprocess
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from typing import Iterable
from urllib.parse import quote, unquote

from . import core, git
from .knowledge import graph, tags
from .knowledge.notes import WIKILINK, key, link_target
from .texts import texts

MAP = "map"
HOME = f"{MAP}/README.md"  # the name GitHub shows when the folder is opened
# First line of every generated page: what tells our files from any other in map/. Any language counts, and so
# do the pages of the tool's earlier name.
MARKERS = re.compile(r"<!-- [^`]*`(?:hy)?vault map`.* -->")

FORGOTTEN_DAYS = 180  # a note can be drawn once it is this old
CYCLE_WEEKS = 12  # and is then drawn once in every cycle of this many weeks

# Folders whose links are followed, then those that can only be the target of a link.
SOURCES = ("notes", "admin", "projects", "tasks", "journal")
TARGETS = ("watches", "handoff", "briefs", "inbox", "archive")


@dataclass(eq=False)
class Doc:
    """One content file."""
    path: str
    type: str
    title: str
    meta: dict
    body: str
    first_line: int  # line of the file where the body starts
    links: list[Doc] = field(default_factory=list)  # what it links to, in order, once each

    @property
    def stem(self) -> str:
        return posixpath.basename(self.path).removesuffix(".md")

    @property
    def status(self) -> str:
        return str(self.meta.get("status") or "")

    @property
    def tags(self) -> list[str]:
        tags = self.meta.get("tags") or []
        return [str(t) for t in (tags if isinstance(tags, list) else [tags])]


@dataclass
class Broken:
    doc: Doc
    line: int
    text: str  # the link as written


@dataclass
class Theme:
    name: str
    page: str
    notes: list[Doc]


# ---------------------------------------------------------------- Markdown

ESCAPED = re.compile(r"^[#>+-]|[\\\[\]`*<~$|]|(?<![^\W_])_|_(?![^\W_])|&(?=#?\w+;)")


def escape(text: object) -> str:
    """Text shown as it is, on one line, inside or outside a link. Only what Markdown would read is escaped,
    so that raw pages stay readable (`vgdl_foo` needs nothing)."""
    return ESCAPED.sub(lambda m: "\\" + m[0], " ".join(str(text).split()))


def code(text: str) -> str:
    """A code span, also when the text holds backticks."""
    longest = max((len(m) for m in re.findall(r"`+", text)), default=0)
    fence = "`" * (longest + 1)
    pad = " " if text.startswith("`") or text.endswith("`") else ""
    return f"{fence}{pad}{text}{pad}{fence}"


def link(page: str, target: str, text: object) -> str:
    """A relative link from one file of the vault to another, percent-encoded."""
    href = quote(posixpath.relpath(target, posixpath.dirname(page)), safe="/")
    return f"[{escape(text)}]({href})"


def sort_key(text: str) -> str:
    return tags.tag_key(text)


def by_title(docs: Iterable[Doc]) -> list[Doc]:
    return sorted(docs, key=lambda d: (sort_key(d.title), d.path))


def unique(docs: Iterable[Doc]) -> list[Doc]:
    return list(dict.fromkeys(docs))


# ---------------------------------------------------------------- dates

def day_of(value: object) -> date | None:
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def month_of(value: object) -> str | None:
    day = day_of(value)
    return f"{day:%Y-%m}" if day else None


# ---------------------------------------------------------------- reading

FENCE = re.compile(r"^[ \t]*(```|~~~).*?(?:^[ \t]*\1[^\n]*$|\Z)", re.S | re.M)
INLINE_CODE = re.compile(r"(`+)(?!`)[^\n]*?(?<!`)\1(?!`)")
MD_LINK = re.compile(r"(?<!!)\[[^\]\n]*\]\(\s*<?([^)>\n]+?\.md)(?:#[^)>\n]*)?>?(?:\s+\"[^\"\n]*\")?\s*\)", re.I)
ATTACHMENT = re.compile(r"\.(?:png|jpe?g|gif|svg|webp|pdf|mp[34]|wav|webm|m4a|canvas)$", re.I)


def without_code(body: str) -> str:
    """The body with its code blanked out; every other character keeps its place."""
    def blank(m: re.Match) -> str:
        return re.sub(r"[^\n]", " ", m[0])

    return INLINE_CODE.sub(blank, FENCE.sub(blank, body))


def read_docs(root: Path) -> list[Doc]:
    words = texts(root)
    out = []
    for folder in (*SOURCES, *TARGETS):
        for item in core.items(root, folder):
            path = item.path.relative_to(root).as_posix()
            kind = str(item.meta.get("type") or "")
            title = str(item.meta.get("title") or "").strip() or item.stem
            if kind == "note":  # a note's title is its file name
                title = item.stem
            elif kind == "journal" and (day := day_of(item.stem)):
                title = words.day(day)
            lines = item.path.read_text(encoding="utf-8").count("\n") - item.body.count("\n")
            out.append(Doc(path, kind, title, item.meta, item.body, lines + 1))
    return out


class Vault:
    """The content files, their links in both directions, and what the pages are made of."""

    def __init__(self, root: Path, today: date):
        self.root = root
        self.t = texts(root)
        self.settings = core.settings(root)
        self.forgotten_page, self.unlinked_page, self.all_page, self.lists_page, self.broken_page, self.no_project_page = (
            f"{MAP}/{name}.md" for name in (self.t.p_forgotten, self.t.p_unlinked, self.t.p_all, self.t.p_lists,
                                            self.t.p_broken, self.t.p_no_project))
        self.week = today - timedelta(days=today.weekday())
        self.docs = read_docs(root)
        self.by_path = {key(d.path): d for d in self.docs}
        self.by_name: dict[str, Doc] = {}
        # Same order of preference as the app: notes by name, other files by name, then by title.
        rank = sorted(self.docs, key=lambda d: (d.path.startswith("archive/"), d.type != "note"))
        for d in rank:
            self.by_name.setdefault(key(d.stem), d)
        for d in rank:
            self.by_name.setdefault(key(d.title), d)

        self.sources = [d for d in self.docs if d.path.split("/")[0] in SOURCES]
        self.backlinks: dict[Doc, list[Doc]] = defaultdict(list)
        self.broken: list[Broken] = []
        for d in self.sources:
            self._read_links(d)

        self.notes = by_title(d for d in self.sources if d.type == "note" and not self.is_list(d))
        self.lists = by_title(d for d in self.sources if d.type == "note" and self.is_list(d))
        self.projects = by_title(d for d in self.sources if d.type == "project")
        self.tasks = by_title(d for d in self.sources if d.type == "task")
        self.journal = sorted((d for d in self.sources if d.type == "journal" and month_of(d.stem)),
                              key=lambda d: d.stem)
        self.project_of = {}
        slugs = {p.stem: p for p in self.projects}
        for d in (*self.notes, *self.tasks):
            if project := slugs.get(str(d.meta.get("project") or "")):
                self.project_of[d] = project

        self.themes = self._themes()
        self.close = self._close()
        self.next = self._chains()
        self.after = {n: d for d, following in self.next.items() for n in following}
        self.around = self._around_pages()
        self.months = sorted({m for d in (*self.notes, *self.tasks, *self.journal) for m in self.months_of(d)})

    def is_list(self, doc: Doc) -> bool:
        return doc.path.startswith(self.settings.lists_dir)

    def project_page(self, project: Doc) -> str:
        return f"{MAP}/{self.t.p_project}-{project.stem}.md"

    def month_page(self, month: str) -> str:
        return f"{MAP}/{self.t.p_month}-{month}.md"

    # links

    def _resolve(self, source: Doc, target: str) -> Doc | None:
        """The file a link names: a path from the root or from the source's folder, else a name."""
        if "/" in target:
            path = target.removesuffix(".md") + ".md"
            near = posixpath.normpath(posixpath.join(posixpath.dirname(source.path), path))
            if found := self.by_path.get(key(path.lstrip("/"))) or self.by_path.get(key(near)):
                return found
        return self.by_name.get(key(link_target(target)))

    def _read_links(self, doc: Doc) -> None:
        found: list[tuple[int, Doc]] = []
        text = without_code(doc.body)

        def line(m: re.Match) -> int:
            return doc.first_line + text.count("\n", 0, m.start())

        for m in WIKILINK.finditer(text):
            target = re.split(r"[|#^]", m[1], maxsplit=1)[0].strip().rstrip("\\")
            if not target or (m[0].startswith("!") and ATTACHMENT.search(target)):
                continue
            if to := self._resolve(doc, target):
                found.append((m.start(), to))
            else:
                self.broken.append(Broken(doc, line(m), m[0]))
        for m in MD_LINK.finditer(text):
            target = unquote(m[1])
            if re.match(r"[a-z][\w+.-]*:|//", target, re.I):
                continue
            path = posixpath.normpath(posixpath.join(posixpath.dirname(doc.path), target))
            if to := self.by_path.get(key(path)):
                found.append((m.start(), to))
            elif path.startswith("..") or not (self.root / path).is_file():
                self.broken.append(Broken(doc, line(m), m[0]))
        doc.links = unique(to for _, to in sorted(found, key=lambda f: f[0]) if to is not doc)
        for to in doc.links:
            self.backlinks[to].append(doc)

    def linked(self, doc: Doc) -> list[Doc]:
        """Files joined to this one by a link, whichever has it."""
        return unique([*doc.links, *self.backlinks[doc]])

    # themes, related notes, chains

    def _themes(self) -> list[Theme]:
        """The owner's themes (knowledge/tags.py); without them, the clusters of knowledge/themes.json."""
        out = []
        for tag, name in tags.tag_themes(self.root):
            wanted = tags.tag_key(tag)
            notes = [n for n in self.notes if wanted in {tags.tag_key(t) for t in n.tags}]
            out.append((name, tag, notes))
        if not out:
            for t in (_json(self.root, "themes.json").get("themes") or []):
                if t["id"] != tags.DIVERS:
                    paths = set(t["notes"])
                    out.append((t["label"], t["id"], [n for n in self.notes if n.path in paths]))
        pages = page_names(self.t.p_theme, [tag for _, tag, _ in out])
        return [Theme(name, page, notes) for (name, _, notes), page in zip(out, pages)]

    def themes_of(self, docs: Iterable[Doc]) -> list[Theme]:
        docs = set(docs)
        return [t for t in self.themes if docs & set(t.notes)]

    def _close(self) -> dict[Doc, list[Doc]]:
        """Notes close in meaning, best first, without the pairs refused or linked since they were computed."""
        related = _json(self.root, "related.json").get("notes") or {}
        refused = graph.refused_pairs(self.root)
        notes = {n.path: n for n in self.notes}
        out = {}
        for path, note in notes.items():
            others = [notes[r["path"]] for r in related.get(path, []) if r["path"] in notes]
            already = self.linked(note)
            out[note] = [o for o in others if o not in already and graph.Pair((path, o.path)) not in refused]
        return out

    def _chains(self) -> dict[Doc, list[Doc]]:
        """Task -> the tasks right after it (`after:`). As in the app, a dropped or missing task and a loop
        make no chain."""
        slugs = {t.stem: t for t in self.tasks}

        def before(task: Doc) -> Doc | None:
            return slugs.get(str(task.meta.get("after") or "").strip())

        out: dict[Doc, list[Doc]] = defaultdict(list)
        for task in self.tasks:
            seen, at = set(), before(task)
            while at and at is not task and at not in seen:
                seen.add(at)
                at = before(at)
            previous = before(task)
            if previous and at is not task and "dropped" not in (task.status, previous.status):
                out[previous].append(task)
        return dict(out)

    def chain(self, first: Doc) -> list[Doc]:
        """The tasks from `first` on, in an order that respects `after`; the longest branch comes first."""
        branches = [self.chain(n) for n in self.next.get(first, [])]
        branches.sort(key=lambda b: -len(b))
        return [first, *(t for b in branches for t in b)]

    def is_locked(self, task: Doc) -> bool:
        before = self.after.get(task)
        return bool(before and before.status != "done"
                    and not (before.meta.get("recurrence") and before.meta.get("done")))

    # pages

    def _around_pages(self) -> dict[Doc, str]:
        """One page per note that has neighbours."""
        notes = sorted((n for n in self.notes if self.linked(n) or self.close[n]), key=lambda n: n.path)
        return dict(zip(notes, page_names(self.t.p_around, [n.title for n in notes])))

    def months_of(self, doc: Doc) -> list[str]:
        """When it was written; for a task, when it was created and finished."""
        if doc.type == "journal":
            values = [doc.stem]
        else:
            values = [doc.meta.get("created"), doc.meta.get("done") if doc.type == "task" else None]
        return [m for m in map(month_of, values) if m]

    def hub(self, doc: Doc) -> str | None:
        """The page of map/ that shows what is around a file."""
        if doc.type == "project" and doc in self.projects:
            return self.project_page(doc)
        if doc.type == "task" and doc in self.tasks:
            return self.project_page(self.project_of[doc]) if doc in self.project_of else self.no_project_page
        if doc in self.journal:
            return self.month_page(doc.stem[:7])
        return self.lists_page if self.is_list(doc) else self.around.get(doc)

    def forgotten(self) -> list[Doc]:
        """This week's old notes. Each old note has its week in every cycle of CYCLE_WEEKS, drawn from its path:
        a note added or removed during the week does not change the others, and all come back in turn."""
        cycle, slot = divmod(self.week.toordinal() // 7, CYCLE_WEEKS)

        def draw(note: Doc) -> int:
            return int(hashlib.sha256(f"{cycle}\0{note.path}".encode()).hexdigest(), 16)

        old = self.week - timedelta(days=FORGOTTEN_DAYS)
        drawn = [n for n in self.notes if draw(n) % CYCLE_WEEKS == slot and not n.path.startswith(self.settings.not_drawn)
                 and (written := day_of(n.meta.get("created"))) and written <= old]
        return sorted(drawn, key=draw)


def _json(root: Path, name: str) -> dict:
    """A file of knowledge/, or {} when it is missing or unreadable."""
    try:
        data = json.loads((root / "knowledge" / name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def page_names(prefix: str, names: list[str]) -> list[str]:
    """map/<prefix>-<slug>.md for each name. The prefix keeps a page from having the name of one of the
    owner's files, which would make `[[name]]` ambiguous in Obsidian."""
    taken: set[str] = set()
    out = []
    for name in names:
        page = stem = f"{MAP}/{prefix}-{core.slugify(name)}"
        n = 2
        while page in taken:
            page, n = f"{stem}-{n}", n + 1
        taken.add(page)
        out.append(page + ".md")
    return out


# ---------------------------------------------------------------- pages

class Page:
    """The lines of one page. Sections without content are left out."""

    def __init__(self, vault: Vault, path: str, title: str, *nav: str):
        self.vault, self.path, self.t = vault, path, vault.t
        home = [] if path == HOME else [self.to(HOME, self.t.home)]
        self.lines = [self.t.marker, "", f"# {title}", ""]
        if home or nav:
            self.lines += [" · ".join([*home, *nav]), ""]

    def to(self, target: str, text: object) -> str:
        return link(self.path, target, text)

    def text(self, *paragraphs: str) -> None:
        for p in paragraphs:
            if p:
                self.lines += [p, ""]

    def section(self, title: str, lines: Iterable[str], level: int = 2) -> None:
        if lines := list(lines):
            self.lines += [f"{'#' * level} {title}", "", *lines, ""]

    def doc(self, doc: Doc) -> str:
        """A link to a file, then one to the page that shows what is around it."""
        hub = self.vault.hub(doc)
        around = f" · {self.to(hub, self.t.around)}" if hub and hub != self.path else ""
        return self.to(doc.path, doc.title) + around

    def docs(self, docs: Iterable[Doc]) -> list[str]:
        return [f"- {self.doc(d)}" for d in docs]

    def months(self, months: Iterable[str]) -> list[str]:
        """One line per year: `- **2024**: January · March`."""
        years: dict[str, list[str]] = defaultdict(list)
        for m in sorted(set(months)):
            years[m[:4]].append(self.to(self.vault.month_page(m), self.t.months[int(m[5:]) - 1]))
        return [f"- **{year}**{self.t.colon} {' · '.join(links)}" for year, links in sorted(years.items(), reverse=True)]

    def themes(self, found: Iterable[Theme]) -> str:
        return " · ".join(self.to(t.page, t.name) for t in found)

    def projects(self, docs: Iterable[Doc]) -> str:
        return " · ".join(self.to(self.vault.project_page(p), p.title) for p in by_title(docs))

    def render(self) -> str:
        return "\n".join(self.lines).rstrip("\n") + "\n"


def home(v: Vault) -> Page:
    t = v.t
    p = Page(v, HOME, t.home)
    p.text(t.home_text)
    drawn = v.forgotten()
    p.section(t.rediscover, [
        *p.docs(drawn[:3]), *([f"- {p.to(v.forgotten_page, t.rediscover_more)}"] if drawn[3:] else [])])
    p.section(t.themes_h, (f"- {p.to(th.page, th.name)}" for th in v.themes))
    projects = []
    for status, (label, _) in t.projects.items():
        if names := p.projects(d for d in v.projects if d.status == status):
            projects.append(f"- **{label}**{t.colon} {names}")
    projects.append(f"- {p.to(v.no_project_page, t.no_project)}")
    p.section(t.projects_h, projects)
    p.section(t.months_h, p.months(v.months))
    p.section(t.other_paths, [
        "- " + t.all_by.format(link=p.to(v.all_page, t.all_link)),
        "- " + p.to(v.lists_page, t.lists),
        "- " + t.forgotten_by.format(link=p.to(v.forgotten_page, t.forgotten)),
        "- " + t.unlinked_by.format(link=p.to(v.unlinked_page, t.unlinked)),
        "- " + p.to(v.broken_page, t.broken),
    ])
    return p


def theme_page(v: Vault, theme: Theme) -> Page:
    t = v.t
    p = Page(v, theme.page, escape(theme.name), t.theme)
    if not theme.notes:
        p.text(t.theme_empty)
    for kind, (label, _) in t.kinds.items():
        p.section(label, p.docs(n for n in theme.notes if n.meta.get("kind") == kind))
    shared = []
    for other in v.themes:
        both = [n for n in theme.notes if n in other.notes]
        if other is not theme and both:
            notes = ", ".join(p.to(n.path, n.title) for n in both[:3]) + ("…" if both[3:] else "")
            shared.append("- " + t.shared_by.format(theme=p.to(other.page, other.name), notes=notes))
    p.section(t.near_themes, shared)
    p.section(t.projects_h, (f"- {p.to(v.project_page(d), d.title)}" for d in by_title(projects_of(v, theme.notes))))
    p.section(t.month_h, p.months(m for n in theme.notes for m in v.months_of(n)))
    return p


def projects_of(v: Vault, docs: Iterable[Doc]) -> set[Doc]:
    """Projects named by these files, or joined to them by a link."""
    out = set()
    for d in docs:
        if d in v.project_of:
            out.add(v.project_of[d])
        out |= {o for o in v.linked(d) if o in v.projects}
    return out


def after(p: Page, task: Doc) -> str:
    before = p.vault.after[task]
    return p.t.after.format(task=p.to(before.path, before.title))


def task_line(p: Page, task: Doc) -> str:
    """A task, with what its state calls for."""
    t, meta = p.t, task.meta
    more = []
    if task.status == "waiting" and meta.get("waiting_on"):
        more.append(t.waits.format(who=escape(meta["waiting_on"])))
    if task.status == "scheduled" and (day := day_of(meta.get("scheduled"))):
        more.append(t.day(day))
    if task.status in ("today", "open", "waiting") and (day := day_of(meta.get("due"))):
        more.append(t.due_on.format(date=t.day(day)))
    if task.status == "done" and (day := day_of(meta.get("done"))):
        more.append(t.day(day))
    if p.vault.is_locked(task) and task.status != "done":
        more.append(after(p, task))
    return f"- {p.to(task.path, task.title)}" + (f" ({', '.join(more)})" if more else "")


def task_sections(p: Page, tasks: list[Doc]) -> None:
    v, states = p.vault, p.t.tasks
    starts = unique(t for t in v.tasks if t in v.next and t not in v.after)
    chains = [c for c in map(v.chain, starts) if set(c) & set(tasks)]
    for chain in chains:
        lines = []
        for i, task in enumerate(chain):
            jump = i and v.after[task] is not chain[i - 1]
            state = states.get(task.status, states["open"])[1]
            lines.append(f"{i + 1}. {p.to(task.path, task.title)} ({state}{', ' + after(p, task) if jump else ''})")
        p.section(p.t.chain, lines)
    for status, (label, _) in states.items():
        p.section(label, (task_line(p, t) for t in tasks
                          if t.status == status or (status == "open" and t.status not in states)))


def project(v: Vault, doc: Doc) -> Page:
    t = v.t
    p = Page(v, v.project_page(doc), escape(doc.title), t.projects.get(doc.status, ("", t.project))[1])
    tasks = [x for x in v.tasks if v.project_of.get(x) is doc]
    linked = v.linked(doc)
    notes = by_title({*(n for n in v.notes if v.project_of.get(n) is doc), *(d for d in linked if d in v.notes)})
    p.text(escape(doc.meta.get("summary") or ""), p.to(doc.path, t.open_project),
           t.lead(t.themes_h, p.themes(v.themes_of(notes))),
           t.lead(t.linked_projects, p.projects(d for d in linked if d in v.projects)))
    task_sections(p, tasks)
    p.section(t.notes, p.docs(notes))
    p.section(t.other_files, p.docs(by_title(
        d for d in linked if d not in v.notes and d not in v.projects and d not in tasks and d not in v.journal)))
    days = [d for d in v.journal if d in linked]
    p.section(t.in_journal, p.docs(days))
    p.section(t.month_h, p.months(m for d in (*tasks, *notes, *days) for m in v.months_of(d)))
    return p


def no_project(v: Vault) -> Page:
    p = Page(v, v.no_project_page, v.t.no_project)
    tasks = [t for t in v.tasks if t not in v.project_of]
    if not tasks:
        p.text(v.t.all_have_project)
    task_sections(p, tasks)
    p.section(v.t.month_h, p.months(m for t in tasks for m in v.months_of(t)))
    return p


def month(v: Vault, name: str) -> Page:
    t = v.t
    at = v.months.index(name)
    before, following = v.months[:at][-1:], v.months[at + 1:][:1]
    page = v.month_page(name)
    title = t.month(name)
    p = Page(v, page, title[0].upper() + title[1:],
             *(link(page, v.month_page(m), f"← {t.month(m)}") for m in before),
             *(link(page, v.month_page(m), f"{t.month(m)} →") for m in following))
    notes = [n for n in v.notes if name in v.months_of(n)]
    done = [x for x in v.tasks if month_of(x.meta.get("done")) == name]
    created = [x for x in v.tasks if month_of(x.meta.get("created")) == name and x not in done]
    days = [d for d in v.journal if d.stem.startswith(name)]
    p.text(t.lead(t.themes_h, p.themes(v.themes_of(notes))),
           t.lead(t.projects_h, p.projects(projects_of(v, [*notes, *done, *created, *days]))))
    plain = [d for d in days if not d.links]
    journal = [f"- {' · '.join(p.to(d.path, t.day_number(day_of(d.stem))) for d in plain)}"] if plain else []
    journal += ["- " + t.leads_to.format(day=p.to(d.path, t.short_day(day_of(d.stem))),
                                         files=", ".join(p.to(o.path, o.title) for o in d.links))
                for d in days if d.links]
    p.section(t.journal, journal)
    p.section(t.written, p.docs(notes))
    p.section(t.finished, by_project(p, done))
    p.section(t.created, by_project(p, created))
    return p


def by_project(p: Page, tasks: list[Doc]) -> list[str]:
    """Tasks under the name of their project."""
    v = p.vault
    lines = []
    for doc in [*v.projects, None]:
        if mine := [t for t in tasks if v.project_of.get(t) is doc]:
            name = p.to(v.project_page(doc), doc.title) if doc else p.to(v.no_project_page, p.t.without_project)
            lines += [f"- {name}", *(f"  - {p.to(t.path, t.title)}" for t in mine)]
    return lines


def around(v: Vault, note: Doc) -> Page:
    t = v.t
    p = Page(v, v.around[note], t.around_title.format(title=escape(note.title)))
    kind = t.kinds.get(str(note.meta.get("kind")), ("", t.note))[1]
    written = month_of(note.meta.get("created"))
    p.text(f"{p.to(note.path, t.open_note)} · {kind}"
           + (f" · {p.to(v.month_page(written), t.month(written))}" if written else ""),
           t.lead(t.themes_h, p.themes(v.themes_of([note]))),
           t.lead(t.project, p.projects([v.project_of[note]] if note in v.project_of else [])))
    p.section(t.links_out, p.docs(note.links))
    p.section(t.links_in, p.docs(by_title(v.backlinks[note])))
    p.section(t.close, p.docs(v.close[note]))
    return p


def forgotten(v: Vault) -> Page:
    t = v.t
    p = Page(v, v.forgotten_page, t.forgotten)
    drawn = v.forgotten()
    p.text(t.forgotten_text.format(date=t.day(v.week)))
    if not drawn:
        p.text(t.forgotten_none)
    for n in drawn:
        written = month_of(n.meta.get("created"))
        found = p.themes(v.themes_of([n]))
        p.lines.append(f"- {p.doc(n)}  \n  {p.to(v.month_page(written), t.month(written))}"
                       + (f" · {found}" if found else ""))
    return p


def unlinked(v: Vault) -> Page:
    t = v.t
    p = Page(v, v.unlinked_page, t.unlinked)
    p.text(t.unlinked_text)
    alone = [n for n in v.notes if not v.linked(n)]
    p.section(t.with_neighbour, (
        "- " + t.close_to.format(note=p.doc(n), other=p.to(v.close[n][0].path, v.close[n][0].title))
        for n in alone if v.close[n]))
    p.section(t.no_neighbour, p.docs(n for n in alone if not v.close[n]))
    return p


def all_notes(v: Vault) -> Page:
    t = v.t
    p = Page(v, v.all_page, t.all_link)
    folders: dict[str, list[Doc]] = defaultdict(list)
    for n in v.notes:
        folders[posixpath.dirname(n.path)].append(n)
    labels = {f"notes/{folder}": t.kinds[kind][0] for folder, kind in core.NOTE_FOLDERS.items()} | {"admin": t.admin}
    for folder in sorted(folders):
        top = "/".join(folder.split("/")[:2])
        rest = folder.removeprefix(top).strip("/")
        label = labels.get(top, escape(top))
        p.section(t.lead(label, escape(rest)) or label, p.docs(folders[folder]))
    return p


def lists(v: Vault) -> Page:
    p = Page(v, v.lists_page, v.t.lists)
    p.text(v.t.lists_text if v.lists else v.t.lists_none)
    p.lines += [f"- {p.to(d.path, d.title)}" for d in v.lists]
    return p


def broken(v: Vault) -> Page:
    p = Page(v, v.broken_page, v.t.broken)
    p.text(v.t.broken_text if v.broken else v.t.broken_none)
    found: dict[Doc, list[Broken]] = defaultdict(list)
    for b in v.broken:
        found[b.doc].append(b)
    for doc in found:  # in the order of SOURCES, then by path
        p.lines.append(f"- {p.to(doc.path, doc.title)}")
        p.lines += ["  - " + v.t.line.format(n=b.line, link=code(b.text))
                    for b in sorted(found[doc], key=lambda b: b.line)]
    return p


def build(root: Path, today: date) -> dict[str, str]:
    """Every page: path from the root -> text."""
    v = Vault(root, today)
    pages = [home(v), forgotten(v), unlinked(v), all_notes(v), lists(v), broken(v), no_project(v),
             *(theme_page(v, t) for t in v.themes), *(project(v, d) for d in v.projects),
             *(month(v, m) for m in v.months), *(around(v, n) for n in v.around)]
    return {p.path: p.render() for p in pages}


# ---------------------------------------------------------------- writing

@dataclass
class Result:
    pages: int
    written: list[str]
    removed: list[str]
    foreign: list[str]  # files in map/ that are not ours, left as they are


def is_ours(path: Path) -> bool:
    try:
        with path.open(encoding="utf-8") as f:
            return bool(MARKERS.fullmatch(f.readline().rstrip("\r\n")))
    except (OSError, UnicodeDecodeError):
        return False


def run(root: Path) -> Result:
    """Write the pages that changed and delete ours that are no longer made. Nothing outside map/ is touched."""
    folder = root / MAP
    if folder.is_symlink() or (folder.exists() and not folder.is_dir()):
        raise core.VaultError(f"{MAP}/ must be a real folder")
    pages = build(root, core.now(root).date())
    result = Result(len(pages), [], [], [])
    # Path.walk does not follow links to folders.
    present = [d / name for d, _, names in folder.walk() for name in names]
    for path in sorted(present):
        rel = path.relative_to(root).as_posix()
        if path.is_symlink() or not is_ours(path):
            result.foreign.append(rel)
        elif rel not in pages:
            path.unlink()
            result.removed.append(rel)
    for rel, text in pages.items():
        path = root / rel
        if rel in result.foreign or (path.is_file() and path.read_bytes() == text.encode()):
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode())
        result.written.append(rel)
    for d, _, _ in list(folder.walk(top_down=False)):
        if d != folder and not any(d.iterdir()):
            d.rmdir()
    return result


def commit(root: Path, result: Result, push: bool = True) -> bool:
    """Commit what differs from the last commit in map/, except files that are not ours. This also picks up
    pages left by a run that wrote them without committing. False when there is nothing to commit."""
    try:
        out = subprocess.run(["git", "status", "--porcelain", "-z", "--no-renames", "-uall", "--", MAP],
                             cwd=root, capture_output=True, text=True, check=True).stdout
    except subprocess.CalledProcessError as e:
        raise core.VaultError(f"git status failed: {e.stderr.strip()}") from None
    changed = [entry[3:] for entry in out.split("\0") if entry]
    paths = [root / rel for rel in changed if rel not in result.foreign]
    if paths:
        git.commit(root, paths, f"{core.me()}: map", push=push)
    return bool(paths)
