![hyvault — a paper boat at dusk](docs/images/banner.svg)

**A calm place for your tasks and notes, kept in order by your assistant.**

Your tasks, your notes and the links between them, as plain Markdown files in a private Git repository. You throw things in. An assistant files them, connects them and brings back the right one at the right time. You think, decide and write.

**[Try the demo](https://hyruuk.github.io/hyvault/demo/)**: an invented vault, in your browser, with nothing to install. **[Set up yours](docs/start.md)**: from nothing to a first conversation with your assistant. [All the documentation](https://hyruuk.github.io/hyvault/) is also a website.

| Today | Knowledge growth |
| --- | --- |
| ![Daily tasks beneath the hills](docs/images/today.png) | ![Opening a branch of conference notes](docs/images/tree.png) |

**[On your phone](docs/phone.md)**, the same vault and a widget for today, straight from your repository:

![The app: today, a note, the graph and the widget](docs/images/phone.png)

*Screenshots use fictional data. Your Markdown lives in a separate private GitHub repository.*

### Why

Every note system asks for the same thing in the end: upkeep. File, tag, link, sort, review. That is the part people stop doing, and the part an agent does well. hyvault is built around that split.

- **Capture first.** A few words are enough, typed, dictated or said to your assistant. Where they go is not your problem.
- **The agent tends, you think.** It files, tags, links, spots a theme that keeps coming back or two notes that disagree. It does so on its own, tells you, and asks when it is not sure. Permanent notes stay yours alone. [What it may do](docs/contract.md).
- **Everything can be undone.** Each change is a commit in plain words, with a button to take it back.
- **Calm.** One to three things for today. No count of what is late, no reproach after a break.
- **Yours.** Plain files, open formats, no database. Any editor and any agent can open them, and the vault outlives this tool.

### What is inside

1. **A format**: how a vault is laid out, one file per item, with [rules written for agents](cli/src/hyvault/files/rules.md), [skills](docs/agents.md#skills) for the common jobs and a schema for each type. A check on each push names what does not follow it.
2. **Upkeep**: a [command line](docs/cli.md) and a nightly job that find related notes, themes and papers, on your computer.
3. **Places to meet**: an Android app with its widget, and a dashboard in the browser. Each works without the other. You tick, search, read and write there. Your assistant uses them too, to ask you a question with ready answers and to show what it changed.

The assistant is the one you already use, as long as it can read and write a Git repository. hyvault does not run one for you, and works without one.

### Run locally

The short version. [Set up your vault](docs/start.md) goes step by step: the vault, the assistant, then the app on your phone, on your computer or online.

Clone **hyvault** and create a separate private repository for your data. You don't need a fork: your data and settings never go into this repository, and [an update](docs/operations.md#versions-and-updates) takes three commands. Use Git, GitHub CLI, Node.js 24 and [uv](https://docs.astral.sh/uv/). Choose an empty sibling directory and an unused private repository name.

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

Open [localhost:8788](http://localhost:8788) on a trusted device. Changes commit directly to your private repo. `--github` makes the first commit, creates the private repository `my-private-data` on your account and has each push checked. Leave it out to do this yourself: the commands are printed, for GitHub or another host. The dashboard and the app need GitHub. The command line and its nightly job work with any Git host. If you already have a compatible vault, skip initialization and set `VAULT_REPO` to its owner and name.

### Explore hyvault

[The guide](docs/guide.md) has a five-minute walkthrough, keyboard shortcuts and all ten visualizations.

- **Home** — Pick a few things for today, tick them off, and browse ten views of your work. Your assistant's questions and changes are one tab away.
- **Tasks** — Sort captures, manage projects and schedule what comes back.
- **Notes** — Read and write Markdown, follow links, explore themes, the graph and the memory of a day.
- **Search** — Press `/` to look through everything.
- **[Reading log](docs/images/reading.png)** — Save a paper, book or talk. Select a branch in Knowledge growth to revisit your notes.
- **[On your phone](docs/phone.md)** — The Android app opens the whole vault, straight from your private repository, and its widget keeps today on your home screen. [Download it](https://github.com/hyruuk/hyvault/releases/latest): there is nothing to build or to host.
- **[Online](app/MOBILE.md)** — Optional: the dashboard in any browser, behind your own sign-in.
- **[Command line](docs/cli.md)** — Add and check files from a terminal or a coding agent. Optionally let your computer group related notes, suggest papers and build a map of linked Markdown pages at night.
- **[Assistant](docs/agents.md)** — [Set it up in a conversation](docs/start.md#have-the-first-conversation), give it [skills](docs/agents.md#skills), and decide [what it may do](docs/contract.md). Email signals are optional.

[Configuration and troubleshooting](docs/operations.md) · [Updating](docs/operations.md#versions-and-updates) · [Changelog](CHANGELOG.md) · [Data formats](cli/src/hyvault/files/rules.md)

Keep credentials, personal notes and Android signing keys out of this repo.

### License

[MIT](LICENSE) © 2026 hyruuk. Third-party dependencies retain their own licenses.
