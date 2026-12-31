# Changelog

Versions follow `0.MINOR.PATCH`. See [Versions and updates](docs/operations.md#versions-and-updates).

## 0.11.0 — 2026-12-31

### Added

- `hyvault`, a [command line](docs/cli.md) for your data: `check`, `today`, `inbox`, `task`, `note`, `handoff`, `lit`.
- `hyvault knowledge` groups related notes and themes with a local model and suggests papers. `hyvault map` writes linked Markdown pages to browse your vault in any editor, in English or French. `hyvault setup nightly` runs both every night.
- `hyvault init` creates a vault with its rules and formats. `hyvault sync` updates them in `.hyvault/`, where any assistant can read them.
- `hyvault setup github` checks each push.

### Changed

- `tools/init_data.py` is replaced by `hyvault init`.
- Reading notes have a documented `reading_type` in the formats.

### To convert

- Existing vault: add `language`, `owner_id` and `agent_id` to `config.yaml` if you do not use the defaults, then run `hyvault sync` and `hyvault check`.

## 0.10.2 — 2026-12-30

### Changed

- The Work section is now called Tasks. The Assistant section keeps that name whatever your assistant is called.
- The README asks you to clone hyvault instead of forking it (#1).

## 0.10.1 — 2026-12-30

### Fixed

- The setup and update scripts no longer report a protected site as exposed. Cloudflare was blocking Python's default user agent.

## 0.10.0 — 2026-12-30

First numbered version. Earlier work was not versioned.

### Added

- Pin a task to keep it in Today until it is done (`pinned: true`).
- Chain tasks with `after: <slug>`. Later steps stay locked until the previous one is done.
- Side projects (`status: side`), listed after the active ones.
- Themes defined by note tags. A note can belong to several themes.
- Sticky note in the Android widget: reminders from the assistant, then what is due soon, what matters and what you could do. Off by default. Android app version code 10.
- Settings for the assistant's display name and the Android package name.
- `app/scripts/update.py` publishes a tagged version to an existing installation from one private settings file.

### Fixed

- Publishing no longer fails on the `[secrets]` table, which Cloudflare Pages refuses.
