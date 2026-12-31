# Command line

`hyvault` reads and writes your vault from a terminal. The apps work without it.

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
| `hyvault sync` | Bring the rules and skills of your vault up to date |

Each change is saved and sent at once. `hyvault COMMAND --help` lists the options. Commands use the vault you are in, or the one chosen with `hyvault use PATH`.

If `hyvault check` takes a line for a password and it is not one, add `hyvault:allow-secret` to it.

## Related notes, themes and papers

Your computer can find which notes go together. It needs [Ollama](https://ollama.com), and your notes stay on it. From the folder where you cloned hyvault:

```sh
uv tool install "./cli[knowledge]"
ollama pull bge-m3
ollama pull llama3.1:8b     # names themes and writes paper searches
hyvault knowledge           # related notes, themes, graph
hyvault knowledge papers    # recent papers for each research theme
```

- By default, themes are groups of similar notes. To choose them yourself, list tags in the themes file. Every note with the tag belongs to the theme.

```markdown
## Themes by tag

- `garden` : The garden
- `bees` : Bees and other visitors
```

- Paper suggestions send short search queries, written from your themes, to [OpenAlex](https://openalex.org). The queries hold a few words, never the text of a note. Papers in Zotero, already read or dismissed are left out. Do not run this command if a theme's name should stay private.

## Map

`hyvault map` writes `map/`: pages by theme, project, month and note, notes without links, links to fix, and a few old notes to rediscover each week. They open in any editor and on GitHub. Start at `map/README.md`. Your own files are never changed.

## Every night

```sh
hyvault setup nightly              # Linux with systemd, 03:30
```

It brings the related notes and the map up to date, and suggests papers on Sundays. A night missed runs when the computer is next on. On another system, schedule `hyvault nightly` yourself.

## Settings

In `config.yaml`, at the root of your vault:

```yaml
timezone: Europe/Paris        # UTC by default
language: en                  # en or fr: generated pages, headings written in notes, theme names
owner_id: owner               # your id in messages
agent_id: agent               # the assistant's
themes_file: docs/themes.md   # the themes you choose, see above
map:
  lists: notes/personal/lists
  not_drawn: [notes/personal/people]   # never brought back by chance
knowledge:
  ignore_lines: ['Recorded with .*']   # whole lines, as regular expressions
  theme_count: 12
```
