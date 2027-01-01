# Changelog

Versions follow `MAJOR.MINOR.PATCH`. See [Versions and updates](docs/developers.md#publish-a-version).

## 1.5.0 — 2026-12-31

### Added

- **The widget says what your assistant did last**, and when. Tap it to open the Assistant page.
- **A cross puts away a reminder that is only there to be read.** It is ticked in your vault, so your assistant knows that you saw it. Tap again within four seconds to keep it.

### Changed

- The arrow of the widget turns when you tap it, as it does in the app.
- The list of notes waits for a short pause after `[[`. On a slow phone, it could still move a letter.

### Removed

- The word Today and the name of the picture, on the widget, and their setting.

## 1.4.0 — 2026-12-31

### Changed

- **What has been waiting comes back.** Your assistant shows one old task in the morning brief, and up to six in the weekly review, as a fact and without reproach. You do it, postpone it, mark it done or let it go. [What it may do](docs/agents.md#what-it-may-do) says so too.
- **Review**, in Tasks, says how long each task has been there.

### Fixed

- A task whose deadline had gone by left Today, and only came back after 30 days. It goes to **Review** the next day.

## 1.3.0 — 2026-12-31

### Added

- **[The app for Linux, Windows and macOS](docs/start.md#4-the-app-on-your-computer)**: the whole vault in a window of its own, with or without a connection. An installer, no terminal.

## 1.2.0 — 2026-12-31

### Added

- [A front page](https://hyruuk.github.io/hyvault/) that shows what hyvault is, before the documentation. The documentation is less than half as long, and what only developers need has [its own page](docs/developers.md).

### Changed

- **Text is written where it is read.** Notes, tasks, projects and journal days have no Edit button and no field any more: click in the text and write. The tools come with the cursor, **Save** and **Cancel** with the first change.
- A lock beside the title keeps a device to reading.
- A link in a text opens with a click, without Ctrl. Pictures, tables and attached files stay in sight while you write.
- A circle is saved as soon as you tick it, and you can go on writing while a text is being saved.

### Fixed

- On some phones with an older Android, a letter could land after the cursor while you were typing.
- **Save** and **Cancel** could miss a tap when the keyboard closed.

## 1.1.0 — 2026-12-31

### Added

- **[Edit without a connection](docs/phone.md#without-a-connection).** Everything you write in the app is kept on the phone, and sent by itself when the connection returns.
- **Changes made in two places are put together**, in the app and on the dashboard online. When the same passage was rewritten twice, both versions stay and you are told.
- A text you are writing follows its note when the note moves elsewhere, and can be brought back when the note was deleted.
- **[Photos](docs/phone.md#photos)**: a camera button on notes, projects and journal days. The photo is made lighter, loses its location, and shows in the note.
- **[The Android app](docs/start.md#3-the-app-on-android) is on the page of each version**, ready to install. There is nothing to build.
- **It updates from there.** The widget shows **Update** when a new version is out. The app asks without a key, and accepts only an update signed like itself.

### Changed

- The app only works alone, straight with GitHub, and the dashboard online no longer has anything for the phone. Each stands on its own, and GitHub keeps them in step.
- **[The documentation is a website](https://hyruuk.github.io/hyvault/)**. The demo moves to [its own page](https://hyruuk.github.io/hyvault/demo/).
- [Set up your vault](docs/start.md) has one step for each thing: the vault on GitHub, basic use, the app on Android, on your computer, online, then the rest.
- Run `hyvault sync`: the rules of your vault now say where photos are.

### By hand

- **An app you built yourself, or got before this version**, is not replaced by the public one, since it has another signature. Open it once with a connection, disconnect it, uninstall it, then [install the public one](docs/start.md#3-the-app-on-android).
- **An app that you go on building, and that was connected to a dashboard**, asks for your repository and a key. It keeps what you chose for the widget.
- **A dashboard online**: `HYVAULT_APK` and `--no-phone` are no longer needed to update it. You can [remove what was made for the phone](app/MOBILE.md#if-your-phone-was-connected-before-version-110) on Cloudflare.
- `phone_search` in `config.yaml` no longer does anything.

## 1.0.0 — 2026-12-31

The first stable version. The app on your phone is now the whole of hyvault, and works alone.

### Added

- **[The app](docs/phone.md)** opens your whole vault: read, write, capture, search, plan, answer your assistant, see and undo what it changed. It talks straight to your private repository on GitHub. There is no site to host, and Cloudflare is optional.
- To connect: your repository, and a key that GitHub makes on a page already filled in. The key opens that repository only, and stays on the phone, encrypted.
- Without a connection, your vault stays readable and searchable, and what you capture is kept and sent later.
- The app prepares its widget itself. A tap on a task, a note or a picture opens it in the app.
- The app updates itself from a release of your private repository: `bash android/build-local.sh --publish owner/my-vault`.
- A skill, `connect-phone`: say "Put hyvault on my phone" to your assistant.

### Changed

- A widget connected to a dashboard online keeps working as before. To let the app work alone: **Connection → Change → Use the app alone**.
- The guide is [in one place for the phone](docs/phone.md). [Hosting](app/MOBILE.md) is a page of its own.

### Fixed

- A task opened from the widget closes again.
- A change that could not be saved is taken back on the page, and a capture keeps its text.
- A note kept from the web can no longer cover the page or slow the search.
- On Android 13, the app stopped when it read a vault.
- The public demo saves what you capture and edit.

### From now on

- A valid file stays valid, or is [converted for you](docs/developers.md#the-format-of-a-vault).
- Known limits: editing needs a connection, files cannot be renamed or moved from the app, there is no app for iPhone, and you build the Android app yourself.

## 0.23.0 — 2026-12-31

The phone app did not change. Run `hyvault sync` to get the new skill.

### Added

- A skill, `put-online`: your assistant puts the dashboard online with you and connects your phone. You type the secrets, it never sees them.
- `app/scripts/online.py`, in three steps: `create`, `check` and `secrets`. `check` says in words what is still open, and finds the identifiers you had to copy. It replaces the questions of `publish.py`. An installation already online has nothing to do.

## 0.22.0 — 2026-12-31

The phone app did not change. Run `hyvault sync` to get the new skills.

### Added

- [A public demo](https://hyruuk.github.io/hyvault/demo/): the whole dashboard with an invented vault, in the browser. What you change stays in the page.
- [Set up your vault](docs/start.md), step by step: create it, connect an assistant, have a first conversation, choose a rhythm.
- Three skills. `first-conversation` sets up a new vault by talking, `sort-notes` finds a place for loose notes, `organize-tasks` offers to split, order and group tasks.
- An empty vault says what to do first, on Today and at the end of `hyvault init`.

### Changed

- The weekly review also sorts the notes of the week and suggests a better shape for up to two tasks.

## 0.21.0 — 2026-12-31

Update the phone app with its button.

### Added

- Results show below the widget's search field as you type, even offline. The phone keeps a copy of the vault for this, so it is off until you add `phone_search: true` to `config.yaml`. [What the phone holds](docs/phone.md#without-a-connection).

## 0.20.0 — 2026-12-31

Update the phone app with its button, then run `hyvault sync`.

### Added

- A search button on the widget, always there. It opens a field with the keyboard ready, then the results on the dashboard.
- Search finds close words too, after the exact ones: a typing mistake, an unfinished word, a word of the same family. When nothing has all your words, it shows what has the most of them.
- The format of the files has a number, now 1, in `.hyvault/format`. If it ever changes, `hyvault sync` converts your files in one commit. [What is promised](docs/developers.md#the-format-of-a-vault).
- Tests run on every push to this repository.

### Changed

- The dashboard writes headings in notes in the `language` of `config.yaml`, like the command line. It wrote them in French before. Notes with `## Links` or `## Liens` both work, in any language.

## 0.19.1 — 2026-12-31

Update the phone app with its new button.

### Changed

- The paper boat is quieter: a thin line, a small bubble on the water, and the name of the note below it in a soft ink. On the phone, a tap anywhere in this picture opens the note.

## 0.19.0 — 2026-12-31

Install the phone app again. From the next version on, its own button does it.

### Added

- An **Update** button at the top of the widget, and in the phone app, when the dashboard offers a newer version of the app.
- The bottom of the phone app says whether it is up to date.

## 0.18.0 — 2026-12-31

Install the phone app again.

### Added

- In the widget, one tap on a mark of a picture opens what it stands for: a note, a project, a theme, a type of reading or a day. [What each picture opens](docs/phone.md#the-widget).
- A page for each day, with its finished and planned tasks, and a page for each type of reading.
- The paper boat catches a bubble with the name of the note it brings back. Tap it to read the note.
- Up to ten tasks for today on the widget, instead of three.

### Fixed

- The phone app no longer jumps to its top for a moment when you change a setting.
- The ripples around the boat move again on the phone.

## 0.17.0 — 2026-12-31

The phone app is unchanged. Run `hyvault sync` to receive the skills.

### Added

- Five [skills for the assistant](docs/agents.md#skills), kept in the vault: file captures, fill in a task, link notes, write the morning brief, do the weekly review. Any agent that reads the repository can follow them.

## 0.16.0 — 2026-12-31

Install the phone app again. Remove `widget_version` from your installation file.

### Added

- An [editor that shows the formatting while you write](docs/guide.md#write), for notes, tasks, projects and journal days. The file keeps the exact Markdown.
- `[[` offers your notes, projects and open tasks. Accents and capitals do not matter.
- Buttons for headings, bold, lists, steps, quotes and links, above the keyboard on a phone.
- Unsaved text survives a closed page, in the same browser.
- The key E edits the open page. Circles in a note or a project can be ticked while reading.

### Changed

- One version number: the phone app shows the hyvault version it comes from. `WIDGET_VERSION` and `widget_version` are gone, and phones are told only when the app itself changed.
- `update.py` asks for `--no-phone` when no APK is given.

### Fixed

- `publish.py` no longer leaves the APK in the local build.

## 0.15.0 — 2026-12-31

Install the phone app again. Set `widget_version` to 12.

### Added

- [What the assistant may do](docs/agents.md#what-it-may-do): what it does alone, what it asks first, what it never does. The rules kept in a vault say the same.
- A light theme for the dashboard and the widget. Dark stays the default.
- One search for the whole vault, with the key `/`.
- Today lists the same reminders and ideas as the phone, with a circle to tick on each task.
- `author` in a note marks an idea of the assistant's own.
- On a phone, the sections and Capture are at the bottom of the screen.

### Changed

- Three sections: Home, Tasks and Notes. Themes are part of Notes, Search replaces the list of files, and the keys 1 to 8 follow the new order. Old links still work.
- The widget's settings moved to the phone app, which was redesigned and shows the widget as it is. Each phone has its own, and starts from the last ones saved on the dashboard. The Widget page and `/api/widget-settings` are gone.
- Everything to tick is a circle.
- Email alerts moved to Settings. The form at the bottom of Today is gone: use Capture.
- Pictures count every task, including those hidden on a phone. Their titles are still never sent.

### Fixed

- In the Zen garden, each name was attached to the plant before its own.
- Names no longer overlap in the graph.

### Removed

- The Forest colours of the widget. Phones that used them switch to dark.

## 0.14.0 — 2026-12-31

Install the phone app again. Set `widget_version` to 11.

### Added

- Each task on the Android widget has a box to finish it. A second tap within four seconds takes it back, and a tick made without a network is sent later.
- Steps written `- [ ]` in a task can be ticked on its page.
- The rules ask the assistant to fill in the text of a task: context, links and small steps, with guesses marked as such.

### Changed

- One tap on a line of the widget opens its task or note, even if the vault has changed since the last refresh.
- The phone's credentials, until now read-only, can finish a task that may appear on the widget. [What they can do](docs/phone.md#the-widget).

## 0.13.0 — 2026-12-31

### Added

- `hyvault init --github` makes the first commit, creates the private repository on GitHub, pushes and has each push checked.

## 0.12.0 — 2026-12-31

### Added

- The Assistant tab shows what needs your answer, what your assistant changed and what its watches found.
- A message can carry `choices`, ready answers to tap, and `about`, the files it concerns. `hyvault handoff send` takes `--choice` and `--about`.
- Each change made by the assistant can be opened and undone, as long as its files did not change since.
- `hyvault init` prints the commands that remain: first commit, private repository on GitHub or elsewhere, checks.

### Changed

- The Messages and Watches views are now one page. Old links still work. The form to start a message is gone from it: use Capture or Today.
- Watches show their last result first, and say when none was written.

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
