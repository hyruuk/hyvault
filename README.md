# hyvault

A single-user dashboard and Android widget for a private collection of Markdown files. Pick today's tasks, capture a thought, link notes, and exchange messages with an assistant. The dashboard can run without an assistant.

## Keep the tools and the data separate

This repository holds the application. Your content lives in **a different private GitHub repository**. The browser reads the current branch and saves edits as Git commits. Your assistant can use that same repository. No particular model or agent vendor is required. The widget gets only eligible task titles, appearance settings, an opaque revision and an app version.

## First run

Use Git, GitHub CLI, Python 3.10+ and Node.js 24 with npm. From this checkout, choose a new empty directory outside this repository. Substitute your own account name below.

```sh
gh auth login
python3 tools/init_data.py ../my-private-data --timezone UTC
git -C ../my-private-data init -b main
git -C ../my-private-data add .gitignore config.yaml
git -C ../my-private-data commit -m "Initialize private workspace"
gh repo create my-private-data --private --source ../my-private-data --push
cd app
npm ci
export VAULT_REPO="YOUR_ACCOUNT/my-private-data"
export HYVAULT_AGENT=agent
npm run dev
```

Open [the local dashboard](http://localhost:8788). Use **Capture** to save an idea, file it as a task in **Inbox**, then pick it for today. Edits write to GitHub immediately. For an existing private repository, skip initialization and set `VAULT_REPO` to its owner and name. Local development uses your GitHub CLI login. Keep it on loopback. A non-default branch must already exist before setting `VAULT_REF`.

- [Data format and assistant setup](docs/agents.md) covers the inbox, change feed and role names.
- [Private hosting and Android](app/MOBILE.md) covers Pages, Access, the home screen and the lock screen.
- Run `npm run check` inside `app/` for type checks, tests and a production build. Run `python3 scripts/test_publish.py` there and `python3 tools/test_tools.py` at the repository root for offline script tests.

## Boundaries

Keep credentials outside Git. A signed-in dashboard browser receives the whole private repository archive at one revision, including any technical files. The app does not download the Git history. Use a dedicated repository and trusted devices. Each installation has its own GitHub credential, authentication policy and Android signing key.

Reminders, daily briefs and link suggestions depend on separately configured agents or generators. The app displays their outputs. The example integration supplies a delivery protocol and a local change reader. No vendor account, scheduler, private content or prebuilt APK is bundled.
