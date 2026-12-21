![hyvault — a paper boat at dusk](docs/images/banner.svg)

A quiet home for your tasks, notes and reading. Pick a few things for today, watch the sun rise as you finish them, and explore your reading history one branch at a time.

| Today | Knowledge growth |
| --- | --- |
| ![Daily tasks beneath the hills](docs/images/today.png) | ![Opening a branch of conference notes](docs/images/tree.png) |

*Screenshots use fictional data. Your Markdown lives in a separate private GitHub repository.*

### Run locally

Fork **hyvault** and clone your fork. Keep the fork for the software and create a separate private repository for your data. Use Git, GitHub CLI, Node.js 24 and Python 3.10+. Choose an empty sibling directory and an unused private repository name.

```sh
gh auth login
python3 tools/init_data.py ../my-private-data --timezone UTC
git -C ../my-private-data init -b main
git -C ../my-private-data add .gitignore config.yaml
git -C ../my-private-data commit -m "Start my vault"
gh repo create my-private-data --private --source ../my-private-data --push
cd app
npm ci
VAULT_REPO="$(gh api user --jq .login)/my-private-data" npm run dev
```

Open [localhost:8788](http://localhost:8788) on a trusted device. Changes commit directly to your private repo. If you already have a compatible vault, skip initialization and set `VAULT_REPO` to its owner and name.

### Try it

- **Today** — Capture a thought, turn it into a task in Inbox and pick it for today. Use the arrows under the landscape to browse ten views.
- **[Reading log](docs/images/reading.png)** — Save a paper, book or talk. Select a branch in Knowledge growth to revisit your notes.
- **[Android and private hosting](app/MOBILE.md)** — Set up Cloudflare Access, build your widget and swipe between illustrations above your tasks. Tap for a hint or double-tap to open the dashboard.
- **[Optional assistant](docs/agents.md)** — Connect a persistent agent to the Markdown handoff files. Email signals are optional.

Keep credentials, personal notes and Android signing keys out of this repo.

[iPhone widget prototype](ios/README.md) · Requires the v7 server and Xcode testing.

### License

[MIT](LICENSE) © 2026 hyruuk. Third-party dependencies retain their own licenses.
