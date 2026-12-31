"""`hyvault check`: frontmatter, schemas, folders, file names, project links, secrets."""

from __future__ import annotations

import json
import re
from dataclasses import asdict, dataclass
from datetime import datetime
from pathlib import Path


from . import __version__, core, formats, secrets
from .core import SLUG_RE

FORBIDDEN_TITLE = '/ \\ : * ? " < > | # ^ [ ]'
FORBIDDEN_TITLE_CHARS = set(FORBIDDEN_TITLE.replace(' ', ''))
PATTERN_HINTS = {
    r"^\d{4}-\d{2}-\d{2}$": "expected YYYY-MM-DD",
    r"^\d{14}$": "expected YYYYMMDDHHMMSS",
    r"^[a-z0-9]+(-[a-z0-9]+)*$": "expected a slug: lowercase a-z, 0-9 and hyphens",
}


@dataclass
class Issue:
    path: str
    line: int
    level: str  # error | warning
    rule: str  # frontmatter | type | schema | folder | kind | filename | project | secret | version
    message: str

    def __str__(self) -> str:
        return f"{self.path}:{self.line}: {self.level} [{self.rule}] {self.message}"


@dataclass
class Report:
    issues: list[Issue]
    items: int
    scanned: int

    @property
    def errors(self) -> list[Issue]:
        return [i for i in self.issues if i.level == "error"]

    @property
    def warnings(self) -> list[Issue]:
        return [i for i in self.issues if i.level == "warning"]

    def text(self) -> str:
        lines = [str(i) for i in self.issues]
        if self.issues:
            lines.append(f"hyvault check: {len(self.errors)} error(s), {len(self.warnings)} warning(s)")
        else:
            lines.append(f"hyvault check: OK ({self.items} items, {self.scanned} files scanned for secrets)")
        return "\n".join(lines)

    def json(self) -> str:
        return json.dumps(
            {
                "ok": not self.errors,
                "errors": len(self.errors),
                "warnings": len(self.warnings),
                "items": self.items,
                "scanned": self.scanned,
                "issues": [asdict(i) for i in self.issues],
            },
            ensure_ascii=False,
            indent=2,
        )


def _key_line(text: str, key: str) -> int:
    for n, line in enumerate(text.splitlines(), 1):
        if n > 1 and line.rstrip() == "---":
            break
        if re.match(rf"{re.escape(key)}\s*:", line):
            return n
    return 1


def _schema_message(err) -> tuple[str | None, str]:
    """(top-level key, readable message) for a jsonschema error."""
    key = str(err.absolute_path[0]) if err.absolute_path else None
    if err.validator == "required":
        key = err.message.split("'")[1]
        return key, f"missing required field `{key}`"
    if err.validator == "pattern":
        hint = PATTERN_HINTS.get(err.validator_value) or err.schema.get("description") or "wrong format"
        msg = f"{err.instance!r}: {hint}"
    elif err.validator == "type" and isinstance(err.instance, (int, float, bool)) and "string" in str(err.validator_value):
        msg = f"{err.instance!r} is a {type(err.instance).__name__}, expected a string (quote it: \"{err.instance}\")"
    else:
        msg = err.message
    where = ".".join(str(p) for p in err.absolute_path)
    return key, f"{where}: {msg}" if where else msg


def _name_problems(rel: str, meta: dict, parties: tuple[str, ...]) -> list[str]:
    parts = rel.split("/")
    top, name = parts[0], parts[-1]
    stem = name.removesuffix(".md")
    if top == "archive":
        return []
    if top in ("notes", "admin"):
        bad = sorted(FORBIDDEN_TITLE_CHARS & set(stem))
        return [f"note titles avoid {' '.join(bad)}"] if bad else []
    if top == "journal":
        if len(parts) != 3 or not re.fullmatch(r"\d{4}", parts[1]) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", stem):
            return ["journal files are named journal/YYYY/YYYY-MM-DD.md"]
        problems = []
        if not _valid_time(stem, "%Y-%m-%d"):
            problems.append(f"{stem} is not a real date")
        if stem[:4] != parts[1]:
            problems.append(f"year folder {parts[1]}/ does not match {stem}")
        if "date" in meta and str(meta["date"]) != stem:
            problems.append(f"date {meta['date']} does not match the file name {stem}")
        return problems
    if len(parts) != 2:
        return [f"{top}/ files go directly in {top}/, not in subfolders"]
    if top == "inbox":
        m = re.fullmatch(rf"(\d{{8}}-\d{{4}})-{SLUG_RE}", stem)
        if not m:
            return ["captures are named YYYYMMDD-HHMM-<slug>.md"]
        return [] if _valid_time(m[1], "%Y%m%d-%H%M") else [f"{m[1]} is not a real date-time"]
    if top == "handoff":
        party = "|".join(map(re.escape, parties))
        m = re.fullmatch(rf"(\d{{8}}-\d{{4}})-({party})-to-({party})-{SLUG_RE}", stem)
        if not m:
            return [f"messages are named YYYYMMDD-HHMM-<from>-to-<to>-<slug>.md (from/to: {', '.join(parties)})"]
        problems = [] if _valid_time(m[1], "%Y%m%d-%H%M") else [f"{m[1]} is not a real date-time"]
        for field, in_name in (("from", m[2]), ("to", m[3])):
            value = str(meta.get(field, ""))
            if value and value.split("@")[0] != in_name:
                problems.append(f"`{field}: {value}` does not match `{in_name}` in the file name")
        return problems
    if top == "briefs":
        m = re.fullmatch(r"(\d{8})-(morning|evening|weekly|sticky)", stem)
        if not m:
            return ["briefs are named YYYYMMDD-<kind>.md (kind: morning, evening, weekly, sticky)"]
        problems = [] if _valid_time(m[1], "%Y%m%d") else [f"{m[1]} is not a real date"]
        if "kind" in meta and meta["kind"] != m[2]:
            problems.append(f"`kind: {meta['kind']}` does not match `{m[2]}` in the file name")
        if "date" in meta and str(meta["date"]).replace("-", "") != m[1]:
            problems.append(f"`date: {meta['date']}` does not match {m[1]} in the file name")
        return problems
    if not re.fullmatch(SLUG_RE, stem):  # tasks, projects, watches
        return [f"{top}/ files are named <slug>.md (lowercase a-z, 0-9, hyphens)"]
    return []


def _valid_time(value: str, fmt: str) -> bool:
    try:
        datetime.strptime(value, fmt)
        return True
    except ValueError:
        return False


def check_item(root: Path, rel: str, settings: core.Settings) -> list[Issue]:
    """Every problem with one content file."""
    text = (root / rel).read_text(encoding="utf-8", errors="replace")
    try:
        meta, _ = core.parse(text)
    except core.FrontmatterError as e:
        return [Issue(rel, 1, "error", "frontmatter", str(e))]

    issues: list[Issue] = []

    def add(rule: str, message: str, key: str | None = None, level: str = "error"):
        issues.append(Issue(rel, _key_line(text, key) if key else 1, level, rule, message))

    parts = rel.split("/")
    expected_type, expected_kind = core.folder_rule(rel)
    item_type = meta.get("type")
    if item_type is None:
        where = f"; {parts[0]}/ holds `type: {expected_type}`" if expected_type else ""
        add("type", f"missing `type`{where}")
        if expected_type is None:
            return issues
        item_type = expected_type
    elif expected_type and item_type != expected_type:
        add("folder", f"`type: {item_type}` does not belong in {parts[0]}/ (expected `{expected_type}`)", "type")
        return issues

    if item_type not in formats.TYPES:
        add("type", f"unknown type {item_type!r}", "type")
        return issues
    for err in sorted(formats.validator(item_type, settings.owner, settings.agent).iter_errors({**meta, "type": item_type}), key=lambda e: list(e.path)):
        key, message = _schema_message(err)
        add("schema", message, key)

    if item_type == "note" and expected_type == "note":
        if parts[0] == "notes" and len(parts) == 2:
            add("folder", "notes go in notes/<kind>/ (" + ", ".join(core.NOTE_FOLDERS) + ")")
        elif parts[0] == "notes" and expected_kind is None:
            add("folder", f"unknown notes folder notes/{parts[1]}/ (use: " + ", ".join(core.NOTE_FOLDERS) + ")")
        elif "kind" in meta and meta["kind"] != expected_kind:
            folder = "/".join(parts[:2]) if parts[0] == "notes" else parts[0]
            add("kind", f"`kind: {meta['kind']}` does not match {folder}/ (expected `{expected_kind}`)", "kind")

    for problem in _name_problems(rel, meta, settings.parties):
        add("filename", problem)

    project = meta.get("project")
    if item_type == "task" and isinstance(project, str) and not (root / "projects" / f"{project}.md").is_file():
        add("project", f"project `{project}` has no file projects/{project}.md", "project", "warning")
    return issues


def scan_file(root: Path, rel: str) -> list[Issue]:
    text = secrets.read_text_file(root / rel)
    if text is None:
        return []
    return [
        Issue(rel, n, "error", "secret",
              f"possible {category} (value not shown); remove it, or mark the line `{secrets.ALLOW_MARKER}` if it is not a secret")
        for n, category in secrets.scan_text(text)
    ]


def _hide_leaks(issue: Issue) -> Issue:
    """Messages may quote field values: never echo one that looks like a secret."""
    if secrets.scan_text(issue.message) and issue.rule != "secret":
        issue.message = "invalid value (not shown: it may hold a secret)"
    return issue


def run(root: Path, paths: list[str] | None = None) -> Report:
    """Check content files and scan for secrets. `paths` (relative to root) restricts both."""
    files = core.repo_files(root)
    if paths:
        wanted = [p.rstrip("/") for p in paths]
        files = [f for f in files if any(f == p or f.startswith(p + "/") or p == "." for p in wanted)]
    settings = core.settings(root)
    issues: list[Issue] = []
    written = formats.written_version(root)
    if not paths and written and written != __version__:
        issues.append(Issue(".hyvault/version", 1, "warning", "version",
                            f"rules and formats come from hyvault {written}, this is {__version__}: run `hyvault sync`"))
    count = 0
    for rel in files:
        if core.is_content(rel):
            count += 1
            issues += check_item(root, rel, settings)
        elif rel.endswith(".md"):
            top = rel.split("/")[0]
            if "/" not in rel and rel not in core.ROOT_FILES:
                issues.append(Issue(rel, 1, "warning", "folder", "Markdown file at the root: items go in a content folder"))
            elif "/" in rel and top not in core.SKIP_DIRS | core.FOLDER_TYPES.keys() and not top.startswith("."):
                issues.append(Issue(rel, 1, "warning", "folder", f"unknown folder {top}/: not checked"))
        issues += scan_file(root, rel)
    return Report([_hide_leaks(i) for i in issues], count, len(files))


def write_failure_handoff(root: Path, report: Report) -> Path | None:
    """For the GitHub Action: a message to the assistant listing the errors. None if the same one is still open."""
    lines = [f"- `{i.path}:{i.line}` [{i.rule}] {i.message}" for i in report.errors]
    body = (
        "`hyvault check` failed on the last push.\n"
        "Fix the files below (see .hyvault/rules.md), commit, push, then set this message to `status: done`.\n\n"
        + "\n".join(lines) + "\n"
    )
    for item in core.items(root, "handoff"):
        if (item.meta.get("from") == "action" and item.meta.get("status") == "open"
                and "check-failed" in item.stem and item.body == body):
            return None
    moment, agent = core.now(root), core.settings(root).agent
    path = core.unique_path(root / "handoff", moment.strftime("%Y%m%d-%H%M") + f"-action-to-{agent}-check-failed")
    meta = {
        "type": "handoff",
        "from": "action",
        "to": agent,
        "subject": "hyvault check failed",
        "status": "open",
        "created": core.stamp(moment),
        "source": "action",
    }
    path.parent.mkdir(exist_ok=True)
    path.write_text(core.render(meta, body), encoding="utf-8")
    return path
