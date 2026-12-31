"""What the write and read commands do. Each write: build the file(s), check them, commit, push."""

from __future__ import annotations

import re
from pathlib import Path

from . import check, core, git
from .core import VaultError
from .recurrence import next_occurrence
from .texts import texts

KIND_FOLDERS = {kind: folder for folder, kind in core.NOTE_FOLDERS.items()}


def save(root: Path, changes: dict[Path, str], action: str, commit: bool = True, push: bool = True) -> list[check.Issue]:
    """Write the files, check them (restore and fail on errors), commit only them. Returns warnings."""
    originals = {p: p.read_text(encoding="utf-8") if p.exists() else None for p in changes}
    for path, text in changes.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    report = check.run(root, [p.relative_to(root).as_posix() for p in changes])
    if report.errors:
        for path, text in originals.items():
            if text is None:
                path.unlink()
            else:
                path.write_text(text, encoding="utf-8")
        raise VaultError("nothing written, hyvault check failed:\n" + report.text())
    if commit:
        git.commit(root, list(changes), f"{core.me()}: {action}", push=push)
    return report.warnings


def _one_line(text: str) -> str:
    return " ".join(text.split())


def _short(text: str, n: int = 50) -> str:
    text = _one_line(text)
    return text if len(text) <= n else text[: n - 1] + "…"


# ---------------------------------------------------------------- inbox

def inbox_add(root: Path, text: str, hint: str | None = None, **opts) -> tuple[Path, list]:
    moment = core.now(root)
    path = core.unique_path(root / "inbox", f"{moment:%Y%m%d-%H%M}-{core.slugify(text, max_words=6)}")
    meta = {"type": "capture", "created": core.stamp(moment), "source": core.me(), "hint": hint}
    return path, save(root, {path: core.render(meta, text)}, f'capture "{_short(text)}"', **opts)


def inbox_list(root: Path) -> list[core.Item]:
    return [i for i in core.items(root, "inbox") if i.meta.get("type") == "capture"]


# ---------------------------------------------------------------- tasks

def task_add(root: Path, title: str, project: str | None = None, due: str | None = None,
             priority: str | None = None, **opts) -> tuple[Path, list]:
    title = _one_line(title)
    path = core.unique_path(root / "tasks", core.slugify(title))
    meta = {
        "type": "task", "title": title, "status": "open", "project": project, "priority": priority,
        "due": due, "created": core.stamp(core.now(root)), "source": core.me(),
    }
    return path, save(root, {path: core.render(meta, "")}, f'add task "{_short(title)}"', **opts)


def task_done(root: Path, slug: str, **opts) -> tuple[Path, dict, list]:
    slug = Path(slug).name.removesuffix(".md")
    path = root / "tasks" / f"{slug}.md"
    if not path.is_file():
        raise VaultError(f"no task tasks/{slug}.md")
    item = core.read_item(path)
    today = core.now(root).date()
    rule = item.meta.get("recurrence")
    if rule:
        try:
            following = next_occurrence(rule, today)
        except ValueError as e:
            raise VaultError(str(e)) from None
        updates = {"status": "scheduled", "scheduled": following.isoformat(), "done": today.isoformat(),
                   "proposed": None, "picked": None}
    else:
        updates = {"status": "done", "done": today.isoformat(), "pinned": None}
    text = core.set_fields(path.read_text(encoding="utf-8"), updates)
    return path, updates, save(root, {path: text}, f"done task {slug}", **opts)


# ---------------------------------------------------------------- handoff

def addressed_to(value: str, who: str) -> bool:
    return value in (who, "any") or value.split("@")[0] == who or value == who.split("@")[0]


def handoff_list(root: Path, to: str | None = None) -> list[core.Item]:
    return [
        i for i in core.items(root, "handoff")
        if i.meta.get("status") == "open" and (to is None or addressed_to(str(i.meta.get("to", "")), to))
    ]


def _handoff_path(root: Path, to: str, subject: str) -> tuple[Path, str]:
    moment = core.now(root)
    stem = f"{moment:%Y%m%d-%H%M}-code-to-{to.split('@')[0]}-{core.slugify(subject, max_words=6)}"
    return core.unique_path(root / "handoff", stem), core.stamp(moment)


def handoff_send(root: Path, to: str, subject: str, text: str, choices: list[str] | None = None,
                 about: list[str] | None = None, **opts) -> tuple[Path, list]:
    settings = core.settings(root)
    if to.split("@")[0] not in (settings.owner, settings.agent, "code", "any"):
        raise VaultError(f"unknown recipient {to!r} (use: {settings.owner}, {settings.agent}, code, code@<host>, any)")
    subject = _one_line(subject)
    path, created = _handoff_path(root, to, subject)
    meta = {"type": "handoff", "from": core.me(), "to": to, "subject": subject, "status": "open"}
    if choices:
        meta["choices"] = [_one_line(c) for c in choices]
    if about:
        missing = [a for a in about if not (root / a).is_file()]
        if missing:
            raise VaultError(f"no such file: {', '.join(missing)}")
        meta["about"] = about
    meta |= {"created": created, "source": core.me()}
    return path, save(root, {path: core.render(meta, text)}, f"message to {to}: {_short(subject)}", **opts)


def handoff_reply(root: Path, message_id: str, text: str, **opts) -> tuple[Path, list]:
    stem = Path(message_id).name.removesuffix(".md")
    original = root / "handoff" / f"{stem}.md"
    if not original.is_file():
        raise VaultError(f"no message handoff/{stem}.md")
    item = core.read_item(original)
    to = str(item.meta.get("from") or "any")
    subject = str(item.meta.get("subject") or stem)
    path, created = _handoff_path(root, to, re.sub(r"^(re:\s*)+", "", subject, flags=re.I))
    meta = {"type": "handoff", "from": core.me(), "to": to,
            "subject": subject if subject.lower().startswith("re:") else f"Re: {subject}",
            "status": "open", "reply_to": stem, "created": created, "source": core.me()}
    changes = {
        path: core.render(meta, text),
        original: core.set_fields(original.read_text(encoding="utf-8"), {"status": "done"}),
    }
    return path, save(root, changes, f"reply to {stem}", **opts)


# ---------------------------------------------------------------- notes

def note_add(root: Path, kind: str, title: str, text: str = "", **opts) -> tuple[Path, list]:
    if kind == "permanent":
        owner = core.settings(root).owner
        raise VaultError(f"permanent notes are written by their owner: propose one with `hyvault handoff send --to {owner}`")
    if kind not in KIND_FOLDERS:
        raise VaultError(f"unknown kind {kind!r} (use: {', '.join(k for k in KIND_FOLDERS if k != 'permanent')})")
    title = _one_line(title)
    bad = sorted(check.FORBIDDEN_TITLE_CHARS & set(title))
    if bad or not title:
        raise VaultError(f"note titles avoid {check.FORBIDDEN_TITLE} (found: {' '.join(bad) or 'empty title'})")
    moment = core.now(root)
    path = core.unique_path(root / "notes" / KIND_FOLDERS[kind], title, sep=" ")
    meta = {"type": "note", "kind": kind, "id": f"{moment:%Y%m%d%H%M%S}", "created": core.stamp(moment),
            "source": core.me()}
    return path, save(root, {path: core.render(meta, text)}, f'add {kind} note "{_short(title)}"', **opts)


# ---------------------------------------------------------------- today

def is_locked(task: core.Item, by_slug: dict[str, core.Item]) -> bool:
    """Its `after` step exists and is not finished. A loop locks nothing."""
    seen = {task.stem}
    step = by_slug.get(str(task.meta.get("after") or ""))
    first = step
    while step is not None:
        if step.stem in seen:
            return False
        seen.add(step.stem)
        step = by_slug.get(str(step.meta.get("after") or ""))
    if first is None or first.meta.get("status") in ("done", "dropped"):
        return False
    return not (first.meta.get("recurrence") and first.meta.get("done"))


def is_today(task: core.Item, today: str) -> bool:
    """Picked for today, or pinned (files/rules.md, "Life of a task")."""
    status = task.meta.get("status")
    if status == "today":
        return True
    if task.meta.get("pinned") is not True or task.meta.get("review") == "obsidian":
        return False
    return status in ("open", "waiting") or (status == "scheduled" and str(task.meta.get("scheduled") or "") <= today)


def today_view(root: Path) -> str:
    moment, t, owner = core.now(root), texts(root), core.settings(root).owner
    today = moment.date().isoformat()
    out = [t.today.format(day=t.days[moment.weekday()], date=t.day(moment.date())), ""]

    briefs = [b for b in core.items(root, "briefs") if b.meta.get("kind") == "morning"]
    if briefs:
        brief = max(briefs, key=lambda b: str(b.meta.get("date", "")))
        heading = re.search(r"^#\s+(.+)$", brief.body, re.M)
        title = brief.meta.get("title") or (heading[1] if heading else None)
        where = brief.path.relative_to(root).as_posix()
        label = f"{title} ({where})" if title else where
        out.append(t.brief.format(date=brief.meta.get("date"), label=label))
    else:
        out.append(t.no_brief)

    def task_line(task: core.Item) -> str:
        due = task.meta.get("due")
        extra = [x for x in (task.meta.get("project"), t.due.format(date=due) if due else None) if x]
        return f"  - {task.meta.get('title', task.stem)}" + (f" ({', '.join(extra)})" if extra else "") + f"  [{task.stem}]"

    tasks = core.items(root, "tasks")
    by_slug = {task.stem: task for task in tasks}
    mine = sorted((x for x in tasks if is_today(x, today)), key=lambda x: x.meta.get("pinned") is not True)
    sections = [
        (t.for_today, [task_line(x) for x in mine]),
        (t.proposed_today, [
            task_line(x) for x in tasks
            if x.meta.get("proposed") == today and x.meta.get("status") not in ("done", "dropped")
            and not is_today(x, today) and not is_locked(x, by_slug)
        ]),
        (t.messages_for.format(owner=owner), [
            "  - " + t.message.format(subject=m.meta.get("subject"), sender=m.meta.get("from"), to=m.meta.get("to"))
            + f"  [{m.stem}]"
            for m in handoff_list(root)
            if addressed_to(str(m.meta.get("to", "")), owner) or addressed_to(str(m.meta.get("to", "")), "code")
        ]),
    ]
    for label, lines in sections:
        out += ["", f"{label}{t.colon}", *(lines or [f"  {t.nothing}"])]
    return "\n".join(out)
