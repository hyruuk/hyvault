![hyvault — a paper boat at dusk](docs/images/banner.svg)

A quiet home for your tasks, notes and reading. Pick a few things for today, watch the sun rise as you finish them, and explore your reading history one branch at a time.

| Today | Knowledge growth |
| --- | --- |
| ![Daily tasks beneath the hills](docs/images/today.png) | ![Opening a branch of conference notes](docs/images/tree.png) |

*Screenshots use fictional data. Your Markdown lives in a separate private GitHub repository.*

### Run locally

Clone **hyvault** and create a separate private repository for your data. You don't need a fork: your data and settings never go into this repository, and `git pull` brings updates. Use Git, GitHub CLI, Node.js 24 and [uv](https://docs.astral.sh/uv/). Choose an empty sibling directory and an unused private repository name.

```sh
gh auth login
git clone https://github.com/hyruuk/hyvault.git
cd hyvault
uv tool install ./cli
hyvault init ../my-private-data --timezone UTC --github
cd app
npm ci
VAULT_REPO="$(gh api user --jq .login)/my-private-data" npm run dev
```

Open [localhost:8788](http://localhost:8788) on a trusted device. Changes commit directly to your private repo. `--github` makes the first commit, creates the private repository `my-private-data` on your account and has each push checked. Leave it out to do this yourself: the commands are printed, for GitHub or another host. The web app and the widget need GitHub. The command line and its nightly job work with any Git host. If you already have a compatible vault, skip initialization and set `VAULT_REPO` to its owner and name.

### Explore hyvault

[Start here](docs/guide.md) for a five-minute walkthrough, keyboard shortcuts and all ten visualizations.

- **Today** — Capture a thought, turn it into a task in Inbox and pick it for today. Use the arrows under the landscape to browse ten views.
- **Tasks** — Triage captures, manage projects and schedule recurring tasks. Revisit a day in Memory.
- **Library** — Search Markdown, follow backlinks and explore the notes graph, themes and suggested papers.
- **[Reading log](docs/images/reading.png)** — Save a paper, book or talk. Select a branch in Knowledge growth to revisit your notes.
- **[Android and private hosting](app/MOBILE.md)** — Set up Cloudflare Access, build your widget and rotate one illustration at a time above your tasks. Tap for a hint or double-tap to open the dashboard.
- **[Command line](docs/cli.md)** — Add and check files from a terminal or a coding agent. Optionally let your computer group related notes, suggest papers and build a map of linked Markdown pages at night.
- **[Optional assistant](docs/agents.md)** — Connect a persistent agent to the Markdown handoff files. Email signals are optional.

[Configuration and troubleshooting](docs/operations.md) · [Updating](docs/operations.md#versions-and-updates) · [Changelog](CHANGELOG.md) · [Data formats](cli/src/hyvault/files/rules.md)

Keep credentials, personal notes and Android signing keys out of this repo.

### License

[MIT](LICENSE) © 2026 hyruuk. Third-party dependencies retain their own licenses.
