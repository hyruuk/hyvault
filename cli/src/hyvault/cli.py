"""`hyvault` command line."""

from __future__ import annotations

import functools
from enum import Enum
from pathlib import Path
from typing import Annotated, Optional

import typer

from . import __version__, commands, core, formats, git, github
from . import check as checks
from . import setup as setups
from .texts import texts


def handled(command):
    """Show a VaultError as `Error: ...` on stderr, exit 1."""

    @functools.wraps(command)
    def wrapper(*args, **kwargs):
        try:
            return command(*args, **kwargs)
        except core.VaultError as e:
            typer.echo(f"Error: {e}", err=True)
            raise typer.Exit(1) from None
        except ModuleNotFoundError as e:
            if e.name not in ("numpy", "sklearn", "httpx"):
                raise
            typer.echo(f"Error: this command needs {e.name}: install hyvault with its `knowledge` extra", err=True)
            raise typer.Exit(1) from None

    return wrapper


app = typer.Typer(no_args_is_help=True, add_completion=False, help="Work with a hyvault data repository: check files, add captures, tasks, notes and messages.")
inbox_app = typer.Typer(help="Captures waiting to be filed. Without a subcommand: list them.")
task_app = typer.Typer(no_args_is_help=True, help="Add tasks, mark them done.")
handoff_app = typer.Typer(help="Messages between the owner, the assistant and coding agents. Without a subcommand: list open ones.")
note_app = typer.Typer(no_args_is_help=True, help="Add notes.")
knowledge_app = typer.Typer(help="Related notes, themes and graph (knowledge/*.json). Without a subcommand: update them.")
setup_app = typer.Typer(no_args_is_help=True, help="Optional: a nightly job on this computer, a check on GitHub.")
app.add_typer(inbox_app, name="inbox")
app.add_typer(task_app, name="task")
app.add_typer(handoff_app, name="handoff")
app.add_typer(note_app, name="note")
app.add_typer(knowledge_app, name="knowledge")
app.add_typer(setup_app, name="setup")

NoCommit = Annotated[bool, typer.Option("--no-commit", help="Write the file only: no git add/commit/push.")]
NoPush = Annotated[bool, typer.Option("--no-push", help="Commit, but do not pull --rebase and push.")]


class Hint(str, Enum):
    task = "task"
    note = "note"
    journal = "journal"
    project = "project"
    cv = "cv"
    unknown = "unknown"


class Priority(str, Enum):
    low = "low"
    normal = "normal"
    high = "high"


class Kind(str, Enum):
    fleeting = "fleeting"
    literature = "literature"
    draft = "draft"
    personal = "personal"
    reference = "reference"


def _version(asked: bool) -> None:
    if asked:
        typer.echo(__version__)
        raise typer.Exit()


@app.callback()
@handled
def main(
    ctx: typer.Context,
    root: Annotated[Optional[Path], typer.Option(help="Vault root (default: $HYVAULT_ROOT, the current directory, then `hyvault use`).")] = None,
    version: Annotated[bool, typer.Option("--version", is_eager=True, callback=_version, help="Show the version.")] = False,
):
    ctx.obj = root


def _root(ctx: typer.Context, any_format: bool = False) -> Path:
    root = core.find_root(ctx.find_root().obj)
    if not any_format:
        formats.require(root)
    return root


def _opts(no_commit: bool, no_push: bool) -> dict:
    return {"commit": not no_commit, "push": not no_push}


def _done(root: Path, path: Path, warnings: list, no_commit: bool, no_push: bool) -> None:
    for w in warnings:
        typer.echo(str(w), err=True)
    state = "written" if no_commit else "committed" if no_push else "committed and pushed"
    typer.echo(f"{path.relative_to(root).as_posix()} ({state})")


# ---------------------------------------------------------------- check

@app.command()
@handled
def check(
    ctx: typer.Context,
    paths: Annotated[Optional[list[Path]], typer.Argument(help="Files or folders to check (default: the whole repo).")] = None,
    json_out: Annotated[bool, typer.Option("--json", help="Machine-readable report.")] = False,
    strict: Annotated[bool, typer.Option("--strict", help="Warnings fail too.")] = False,
    handoff: Annotated[bool, typer.Option("--handoff", help="On errors, write a message to the assistant in handoff/ (GitHub Action).")] = False,
):
    """Validate content files (frontmatter, schema, folder, file name) and scan every file for secrets."""
    root = _root(ctx)
    rels = None
    if paths:
        rels = []
        for p in paths:
            absolute = p.resolve() if p.is_absolute() or p.exists() else (root / p).resolve()
            try:
                rels.append(absolute.relative_to(root).as_posix())
            except ValueError:
                raise core.VaultError(f"{p} is outside the vault {root}") from None
    report = checks.run(root, rels)
    typer.echo(report.json() if json_out else report.text())
    failed = bool(report.errors) or (strict and bool(report.warnings))
    if failed and handoff and report.errors:
        written = checks.write_failure_handoff(root, report)
        typer.echo(f"handoff: {written.relative_to(root).as_posix()}" if written else "handoff: same message already open", err=True)
    raise typer.Exit(1 if failed else 0)


# ---------------------------------------------------------------- today

@app.command()
@handled
def today(ctx: typer.Context):
    """Today's page: morning brief, today's tasks, proposed tasks, open messages for the owner and coding agents."""
    typer.echo(commands.today_view(_root(ctx)))


# ---------------------------------------------------------------- inbox

@inbox_app.callback(invoke_without_command=True)
@handled
def inbox(ctx: typer.Context):
    if ctx.invoked_subcommand:
        return
    root = _root(ctx)
    captures = commands.inbox_list(root)
    for c in captures:
        hint = f" [{c.meta['hint']}]" if c.meta.get("hint") else ""
        first = next((line for line in c.body.splitlines() if line.strip()), "")
        typer.echo(f"{c.stem}{hint}  {first}")
    if not captures:
        typer.echo(texts(root).inbox_empty)


@inbox_app.command("add")
@handled
def inbox_add(
    ctx: typer.Context,
    text: Annotated[str, typer.Argument(help="What to capture, as said.")],
    hint: Annotated[Optional[Hint], typer.Option(help="What it should probably become.")] = None,
    no_commit: NoCommit = False,
    no_push: NoPush = False,
):
    """Add a capture to inbox/ for the assistant to file."""
    root = _root(ctx)
    path, warnings = commands.inbox_add(root, text, hint.value if hint else None, **_opts(no_commit, no_push))
    _done(root, path, warnings, no_commit, no_push)


# ---------------------------------------------------------------- tasks

@task_app.command("add")
@handled
def task_add(
    ctx: typer.Context,
    title: Annotated[str, typer.Argument()],
    project: Annotated[Optional[str], typer.Option(help="Project slug (projects/<slug>.md).")] = None,
    due: Annotated[Optional[str], typer.Option(help="Hard deadline, YYYY-MM-DD.")] = None,
    priority: Annotated[Optional[Priority], typer.Option()] = None,
    no_commit: NoCommit = False,
    no_push: NoPush = False,
):
    """Add a task to the backlog (status open)."""
    root = _root(ctx)
    path, warnings = commands.task_add(root, title, project, due, priority.value if priority else None,
                                       **_opts(no_commit, no_push))
    _done(root, path, warnings, no_commit, no_push)


@task_app.command("done")
@handled
def task_done(
    ctx: typer.Context,
    slug: Annotated[str, typer.Argument(help="Task file name without .md.")],
    no_commit: NoCommit = False,
    no_push: NoPush = False,
):
    """Mark a task done; a recurring task is rescheduled to its next occurrence."""
    root = _root(ctx)
    path, updates, warnings = commands.task_done(root, slug, **_opts(no_commit, no_push))
    if updates["status"] == "scheduled":
        typer.echo(f"next: {updates['scheduled']}")
    _done(root, path, warnings, no_commit, no_push)


# ---------------------------------------------------------------- handoff

def _print_messages(root: Path, to: str | None = None) -> None:
    messages = commands.handoff_list(root, to)
    for m in messages:
        typer.echo(f"{m.stem}  {m.meta.get('from')} → {m.meta.get('to')}: {m.meta.get('subject')}")
    if not messages:
        typer.echo(texts(root).no_message)


@handoff_app.callback(invoke_without_command=True)
@handled
def handoff(ctx: typer.Context):
    if not ctx.invoked_subcommand:
        _print_messages(_root(ctx))


@handoff_app.command("list")
@handled
def handoff_list(
    ctx: typer.Context,
    to: Annotated[Optional[str], typer.Option(help="Only messages to this recipient (code matches code@<host>; `any` always matches).")] = None,
):
    """List open messages."""
    _print_messages(_root(ctx), to)


@handoff_app.command("send")
@handled
def handoff_send(
    ctx: typer.Context,
    text: Annotated[str, typer.Argument(help="The message.")],
    to: Annotated[str, typer.Option(help="Recipient: the owner's or the assistant's id, code, code@<host> or any.")],
    subject: Annotated[str, typer.Option(help="One-line subject.")],
    choice: Annotated[Optional[list[str]], typer.Option(help="A ready answer the owner can tap in the dashboard (repeat, 5 at most).")] = None,
    about: Annotated[Optional[list[str]], typer.Option(help="A file the message is about, such as tasks/order-the-seeds.md (repeat).")] = None,
    no_commit: NoCommit = False,
    no_push: NoPush = False,
):
    """Send a message."""
    root = _root(ctx)
    path, warnings = commands.handoff_send(root, to, subject, text, choices=choice, about=about, **_opts(no_commit, no_push))
    _done(root, path, warnings, no_commit, no_push)


@handoff_app.command("reply")
@handled
def handoff_reply(
    ctx: typer.Context,
    message_id: Annotated[str, typer.Argument(metavar="ID", help="File name of the message answered, without .md.")],
    text: Annotated[str, typer.Argument(help="The answer.")],
    no_commit: NoCommit = False,
    no_push: NoPush = False,
):
    """Answer a message (reply_to) and set the original to done."""
    root = _root(ctx)
    path, warnings = commands.handoff_reply(root, message_id, text, **_opts(no_commit, no_push))
    _done(root, path, warnings, no_commit, no_push)


# ---------------------------------------------------------------- notes

@note_app.command("add")
@handled
def note_add(
    ctx: typer.Context,
    title: Annotated[str, typer.Argument(help="The note's title (= file name).")],
    text: Annotated[str, typer.Argument(help="The note.")] = "",
    kind: Annotated[Kind, typer.Option(help="Note kind (permanent notes are written by their owner).")] = Kind.fleeting,
    no_commit: NoCommit = False,
    no_push: NoPush = False,
):
    """Add a note in notes/<kind>/ with a Zettelkasten id."""
    root = _root(ctx)
    path, warnings = commands.note_add(root, kind.value, title, text, **_opts(no_commit, no_push))
    _done(root, path, warnings, no_commit, no_push)


# ---------------------------------------------------------------- knowledge

ZoteroDb = Annotated[Optional[Path], typer.Option("--zotero", help="Zotero database (default: $ZOTERO_DB or ~/Zotero/zotero.sqlite); only a copy in .cache/ is opened.")]


def _commit_outputs(root: Path, written: list[Path], action: str, no_commit: bool, no_push: bool) -> None:
    for p in written:
        typer.echo(f"{p.relative_to(root).as_posix()} (updated)")
    if not written:
        typer.echo("knowledge/: no change")
    elif not no_commit:
        git.commit(root, written, f"{core.me()}: {action}", push=not no_push)
        typer.echo("committed" if no_push else "committed and pushed")


@knowledge_app.callback(invoke_without_command=True)
@handled
def knowledge(
    ctx: typer.Context,
    force: Annotated[bool, typer.Option("--force", help="Recompute even if no note changed.")] = False,
    no_commit: NoCommit = False,
    no_push: NoPush = False,
):
    """Embed the notes (Ollama bge-m3), then write knowledge/related.json, themes.json and graph.json."""
    if ctx.invoked_subcommand:
        return
    from .knowledge import job

    root = _root(ctx)
    result = job.run(root, force=force)
    for w in result.warnings:
        typer.echo(f"warning: {w}", err=True)
    if result.skipped:
        typer.echo(f"no note changed since the last run ({result.stats['notes']} notes): nothing to do (--force to rerun)")
        return
    s = result.stats
    rest = f"{s['loose']} notes in none" if "loose" in s else f"{s['divers']} grouped apart"
    typer.echo(f"{s['notes']} notes, {s['chunks']} chunks ({s['embedded']} embedded, {s['cached']} cached), "
               f"{s['themes']} themes + {rest}, {s['links']} links, "
               f"{s['similar_edges']} similar edges, {s['seconds']} s")
    _commit_outputs(root, result.written, "knowledge", no_commit, no_push)


@knowledge_app.command("papers")
@handled
def knowledge_papers(
    ctx: typer.Context,
    zotero_db: ZoteroDb = None,
    no_commit: NoCommit = False,
    no_push: NoPush = False,
):
    """Suggest recent papers per theme (OpenAlex), skipping those in Zotero or in literature notes."""
    from .knowledge import papers

    parent = ctx.parent.params if ctx.parent else {}
    no_commit = no_commit or parent.get("no_commit", False)
    no_push = no_push or parent.get("no_push", False)
    root = _root(ctx)
    result = papers.run(root, zotero_db=zotero_db)
    for w in result.warnings:
        typer.echo(f"warning: {w}", err=True)
    s = result.stats
    typer.echo(f"{s['papers']} papers for {s['themes']} themes ({s['requests']} OpenAlex requests)")
    _commit_outputs(root, result.written, "knowledge papers", no_commit, no_push)


# ---------------------------------------------------------------- map

@app.command("map")
@handled
def map_pages(ctx: typer.Context, no_commit: NoCommit = False, no_push: NoPush = False):
    """Write map/: pages that link notes, tasks, projects and journal days, by theme, project, month and note."""
    from . import vaultmap

    root = _root(ctx)
    result = vaultmap.run(root)
    for rel in result.foreign:
        typer.echo(f"warning: {rel} is not a generated page: left as it is", err=True)
    typer.echo(f"{vaultmap.MAP}/: {result.pages} pages, {len(result.written)} written, {len(result.removed)} removed")
    if not no_commit and vaultmap.commit(root, result, push=not no_push):
        typer.echo("committed" if no_push else "committed and pushed")


# ---------------------------------------------------------------- this vault and this computer

@app.command()
@handled
def init(
    path: Annotated[Path, typer.Argument(help="A new or empty folder: the private repository of your data.")],
    timezone: Annotated[str, typer.Option(help="IANA zone, such as Europe/Paris.")] = "UTC",
    language: Annotated[str, typer.Option(help="Language of the generated pages: en or fr.")] = "en",
    owner: Annotated[str, typer.Option(help="Your id in messages: lowercase letters, digits, hyphens.")] = "owner",
    agent: Annotated[str, typer.Option(help="The assistant's id in messages.")] = "agent",
    on_github: Annotated[bool, typer.Option("--github", help="Also commit it, create a private GitHub repository named after the folder, push, and check each push. Uses the GitHub CLI.")] = False,
):
    """Create an empty vault: folders, settings, rules and formats. Without --github, nothing is committed or sent."""
    account = github.ready(path) if on_github else None
    root = setups.init(path, timezone=timezone, language=language, owner_id=owner, agent_id=agent)
    typer.echo(github.publish(root, account) if account else setups.next_steps(root))


@app.command()
@handled
def use(path: Annotated[Path, typer.Argument(help="Your vault.")]):
    """Choose the vault that commands use when run from anywhere else."""
    typer.echo(f"{core.use(path)} is now the default vault")


@app.command()
@handled
def sync(ctx: typer.Context, no_commit: NoCommit = False, no_push: NoPush = False):
    """Copy this version's rules, skills and formats to .hyvault/, where agents read them. Run it after each update.

    If the format of the files changed, convert them too, in the same commit."""
    root = _root(ctx, any_format=True)
    changed = formats.sync(root)
    typer.echo(f"{formats.FOLDER}/: hyvault {__version__}, {len(changed)} files updated")
    if changed and not no_commit:
        git.commit(root, changed, f"{core.me()}: rules, skills and formats of hyvault {__version__}", push=not no_push)
        typer.echo("committed" if no_push else "committed and pushed")


@app.command()
@handled
def nightly(ctx: typer.Context):
    """Pull, update knowledge/ and map/, suggest papers when it is time, push. For a scheduler."""
    from . import nightly as job

    job.run(_root(ctx), typer.echo)


@setup_app.command("nightly")
@handled
def setup_nightly(
    ctx: typer.Context,
    at: Annotated[str, typer.Option(help="Local time, HH:MM.")] = "03:30",
    show: Annotated[bool, typer.Option("--print", help="Print the systemd units instead of installing them.")] = False,
):
    """Run `hyvault nightly` every night on this computer (Linux with systemd)."""
    root = _root(ctx)
    if show:
        for name, text in setups.nightly_units(root, at).items():
            typer.echo(f"# {name}\n{text}")
        return
    for path in setups.nightly(root, at):
        typer.echo(str(path))


@setup_app.command("github")
@handled
def setup_github(ctx: typer.Context, no_commit: NoCommit = False, no_push: NoPush = False):
    """Add a GitHub Action that checks every push and tells the assistant when a file is wrong."""
    root = _root(ctx)
    path = setups.workflow(root)
    if not no_commit and git.git(root, "status", "--porcelain", "--", str(path)):
        git.commit(root, [path], f"{core.me()}: check every push", push=not no_push)
    _done(root, path, [], no_commit, no_push)


# ---------------------------------------------------------------- literature

@app.command("lit")
@handled
def lit(
    ctx: typer.Context,
    query: Annotated[list[str], typer.Argument(help="DOI, citekey, or words of the title.")],
    zotero_db: ZoteroDb = None,
    no_commit: NoCommit = False,
    no_push: NoPush = False,
):
    """Create notes/literature/<Author Year Title>.md from Zotero (or OpenAlex for a DOI not in Zotero)."""
    from . import lit as lit_notes

    root = _root(ctx)
    path, warnings = lit_notes.lit(root, " ".join(query), zotero_db, **_opts(no_commit, no_push))
    _done(root, path, warnings, no_commit, no_push)
