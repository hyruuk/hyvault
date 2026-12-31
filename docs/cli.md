# Command line

[Local setup](../README.md) · [User guide](guide.md) · [Assistant](agents.md) · [Configuration](operations.md)

`hyvault` reads and writes the Markdown files of your private data repository. You can use it without the dashboard, and the dashboard without it.

## Install

You need [uv](https://docs.astral.sh/uv/). From a clone of hyvault:

```sh
uv tool install ./cli                  # files, map
uv tool install "./cli[knowledge]"     # also related notes, themes and papers
```

`hyvault init PATH` creates a vault on your computer and prints how to save it in a private repository, on GitHub or elsewhere. With `--github` it does so itself: first commit, private repository named after the folder, push, and a check of each push. This needs the [GitHub CLI](https://cli.github.com), signed in. Nothing is written if something is missing or the name is taken.

In an existing vault, run `hyvault sync` once. Commands use the vault you are in. From anywhere else they use `--root`, then `$HYVAULT_ROOT`, then the one chosen with `hyvault use PATH`.

## Everyday commands

| Command | Does |
|---|---|
| `hyvault today` | Morning brief, today's tasks, suggestions, open messages |
| `hyvault inbox`, `hyvault inbox add TEXT` | List or add captures |
| `hyvault task add TITLE`, `hyvault task done SLUG` | Add a task, finish it. A recurring task moves to its next date. |
| `hyvault note add [--kind KIND] TITLE [TEXT]` | Add a note. Permanent notes are left to you. |
| `hyvault handoff list`, `send`, `reply` | Messages between you, the assistant and coding agents |
| `hyvault lit DOI`, `CITEKEY` or `TITLE WORDS` | A reading note from your local Zotero library. A DOI missing there is looked up on OpenAlex. |
| `hyvault check` | Formats, folders, file names, and a search for secrets in every file |
| `hyvault sync` | Copy this version's rules, skills and formats to `.hyvault/`, and convert your files if their format changed |

Each write is checked first, then committed alone as `code@<computer>: …`, rebased and pushed. Use `--no-push` to commit only and `--no-commit` to write only. `hyvault COMMAND --help` lists the options.

`hyvault check` prints the place and kind of a possible secret, never its value. Add `hyvault:allow-secret` to a line that is not one.

## Settings

In `config.yaml`, at the root of your vault. Everything is optional.

```yaml
timezone: Europe/Paris        # UTC by default
language: en                  # en or fr: generated pages, headings written in notes, theme names
owner_id: owner               # your id in messages
agent_id: agent               # the assistant's
themes_file: docs/themes.md   # the themes you choose, see below
phone_search: false           # only with a dashboard online. true: the phone keeps a copy of the vault to search in it
map:
  lists: notes/personal/lists
  not_drawn: [notes/personal/people]   # never brought back by chance
knowledge:
  ignore_lines: ['Recorded with .*']   # whole lines, as regular expressions
  theme_count: 12
```

If the vault has a `.hyvault/install.json`, its `timezone`, `owner_id` and `agent_id` are used when `config.yaml` has none.

## Related notes, themes and papers

These need a computer with [Ollama](https://ollama.com). Your notes stay on it.

```sh
ollama pull bge-m3
ollama pull llama3.1:8b     # names themes and writes paper searches
hyvault knowledge           # related notes, themes, graph
hyvault knowledge papers    # recent papers for each research theme
```

- Results go to `knowledge/*.json`, read by the dashboard. Nothing is computed again when no note changed.
- By default, themes are groups of similar notes. To choose them yourself, list tags in the themes file. Every note with the tag belongs to the theme.

```markdown
## Themes by tag

- `garden` : The garden
- `bees` : Bees and other visitors
```

- Paper suggestions send short search queries, written from your themes, to [OpenAlex](https://openalex.org). The queries hold a few words, never the text of a note. Papers in Zotero, already read or dismissed are left out. Do not run this command if a theme's name should stay private.

## Map

`hyvault map` writes `map/`: pages by theme, project, month and note, notes without links, links to fix, and a few old notes to rediscover each week. They use plain Markdown and relative links, so they work in any editor and on GitHub. Start at `map/README.md`. Your own files are never changed. The pages show titles, dates and states, not the text of notes.

A generated page starts with a marker. Any other file you put in `map/` is left alone.

## Every night

This needs the `knowledge` extra and Ollama, [as above](#related-notes-themes-and-papers).

```sh
hyvault setup nightly              # Linux with systemd, 03:30
hyvault setup nightly --print      # show the units only
```

This pulls, updates the knowledge files and the map, suggests papers on Sundays or when themes change, then pushes. With GitHub, it uses your GitHub CLI credentials over HTTPS. A night missed runs when the computer is next on. On another system, schedule `hyvault nightly` yourself.

`hyvault setup github` adds a GitHub Action that checks each push. On an error, it leaves the assistant a message naming the files. Pushing it needs a GitHub credential with the `workflow` permission.
