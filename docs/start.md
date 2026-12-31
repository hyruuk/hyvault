# Set up your vault

From nothing to a vault that you use every day. Only the first step is required. After it, take what you need, in any order: the phone, the computer and the web app each work without the others, and GitHub keeps them in step.

[Try the demo](https://hyruuk.github.io/hyvault/demo/) first if you want to see where this leads. Everything in it is invented.

| Step | What you get |
| --- | --- |
| 1. [Create your vault on GitHub](#1-create-your-vault-on-github) | Your notes and tasks, in a private repository of your own |
| 2. [Basic use](#2-basic-use) | An assistant that keeps them in order |
| 3. [The app on Android](#3-the-app-on-android) | The whole vault on your phone, and a widget for today |
| 4. [The app on your computer](#4-the-app-on-your-computer) | The same in a window of your browser |
| 5. [The web app, on Cloudflare](#5-the-web-app-on-cloudflare) | The same in any browser, such as on an iPhone |
| 6. [Go further](#6-go-further) | A morning brief, a weekly review, your own rules, related notes |

## 1. Create your vault on GitHub

Your vault is a folder of text files in a private repository of your own. hyvault, the tool, stays apart: your notes never go into it.

You need a [GitHub account](https://github.com/signup), and on your computer Git, the [GitHub CLI](https://cli.github.com) and [uv](https://docs.astral.sh/uv/). Choose your [time zone](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones), and add `--language fr` for headings in French.

```sh
gh auth login
git clone https://github.com/hyruuk/hyvault.git
uv tool install ./hyvault/cli
hyvault init my-vault --timezone Europe/Paris --github
hyvault use my-vault
```

You now have a folder `my-vault` on your computer, and a private repository of the same name on GitHub, where each change is checked. `gh repo view my-vault --web`, from the folder that holds it, opens it: it should say **Private**.

`--github` does that last part. Without it nothing is sent, and the next commands are printed for you.

## 2. Basic use

You throw things in: a thought, a task, a link. Your assistant files them, and brings back the right one at the right time. You can also do everything by hand, in the app or [from a terminal](cli.md#everyday-commands).

### Connect an assistant

hyvault comes without an assistant. Use one that can **read and write files in a Git repository**. How it is told what to do is the same for all:

- `AGENTS.md`, at the root of the vault, is what it reads first. Your own rules go there.
- `.hyvault/rules.md` has the formats, and [what it may do](contract.md).
- `.hyvault/skills/` has one page per job. [The list](agents.md#skills).

**A coding agent on your computer** is the simplest start. Open it in the folder of your vault. Many read `AGENTS.md` by themselves. If yours does not, begin with "Read AGENTS.md".

With **Claude Code**, for example, from the folder that holds your vault:

```sh
cd my-vault
mkdir -p .claude/skills && (cd .claude/skills && ln -sf ../../.hyvault/skills/* .)   # optional: skills load on their own
claude
```

**An assistant in the cloud** needs access to that one repository, to read and to write. Give it no other. It then works while your computer is off, which suits a morning brief.

Your assistant reads the whole vault, and what it reads goes to the company that runs it. Choose one you trust with your notes.

### Have the first conversation

Say:

> Read AGENTS.md, then let's have the first conversation.

It asks one thing at a time, for about ten minutes, and saves as you go:

1. **What is on your mind.** Anything, in any order. It finds the projects behind it, sorts it into tasks and ideas, and shows you the result.
2. **What it may do alone.** By default it files, links and suggests, and asks before it drops, moves or rewrites. Change what you like.
3. **When to come back**: a brief in the morning, a review each week, or neither.
4. If it is not plain by then: how to talk to you, and what to leave alone.

Your answers become a few sentences under **My rules**, in `AGENTS.md`. You can edit them by hand. They might look like this:

```markdown
## My rules

- Write to me in French, in short sentences.
- Never rename my notes.
- On Mondays, suggest one task only.
- Leave my health out of the brief.
```

To start again another day: "Let's go through the first conversation again".

### Every day

| You say | It does |
| --- | --- |
| "Note this: …" | Files it in the right place, in your words |
| "What is on today?" | Shows today's tasks, and suggests |
| "Help me start this task" | Adds context and small steps |
| "My project is stuck" | Finds what blocks it, and offers a better order |
| "Sort my notes" | Finds a place for those that have none |
| "What goes with this idea?" | Brings back related notes |
| "Undo that" | Takes back its last change |

You can also write in the app: press **C** on a computer or **Capture** on a phone, and type. When your assistant gets something wrong, undo it or say so: it offers one sentence to add to your rules.

| It is | When |
| --- | --- |
| A capture | You have a thought and no time. A few words are enough, it is filed later. |
| A task | There is something to do. One to three of them are for today. |
| A note | There is something to keep. Notes link to each other with `[[the title of a note]]`. |
| A project | Several tasks and notes go together. |

[The guide](guide.md) shows each page of the app, and has a five-minute tour.

## 3. The app on Android

It opens your whole vault: read, write, search, tick, take photos, answer your assistant. It works without a connection, and its widget keeps today's tasks on your home screen. It talks straight to your repository. You need Android 13 or later.

**With your assistant.** On your computer, say:

> Put hyvault on my phone.

It tells you what to tap, one step at a time.

**By hand:**

1. On the phone, open [the latest version of hyvault](https://github.com/hyruuk/hyvault/releases/latest), download `hyvault-X.Y.Z.apk` and open it.
2. Open **hyvault**, enter your repository, as `you/my-vault`, then **Make the key on GitHub**. Choose **Only select repositories**, pick your vault, generate the key and copy it.
3. Paste it in the app, then **Open**. In **Settings → Widget and connection**, place the widget.

[All that the app does](phone.md): offline, photos, the widget, updates, and what to do if you lose your phone.

## 4. The app on your computer

The same pages, run by your computer and opened in your browser. There is no installer yet for Windows, macOS or Linux: it starts from a terminal. You need [Node.js 24](https://nodejs.org).

```sh
cd hyvault/app
npm ci
VAULT_REPO="$(gh api user --jq .login)/my-vault" npm run dev
```

Open [localhost:8788](http://localhost:8788). A new vault is empty, and the page says what to do next. The app is there as long as the terminal is open. The next time, only the last command is needed, from the same folder.

It needs a connection, since it reads and writes your repository on GitHub. Only this computer can open it.

## 5. The web app, on Cloudflare

Optional. Put the same pages online, behind your own sign-in, if you want them on an iPhone, a tablet or a computer where you cannot install anything. You do not need it for Android.

It uses Cloudflare Pages and its sign-in, free for this use. Cloudflare asks for payment details all the same. On your computer, say:

> Put my dashboard online with me.

Your assistant runs the commands and tells you what to click. You type the secrets yourself, and it never sees them. [The same by hand](../app/MOBILE.md).

## 6. Go further

### Choose a rhythm

Nothing here starts by itself. A routine runs when you ask for it, or when your assistant's scheduler does.

| When | Say, or schedule | What happens |
| --- | --- | --- |
| Every morning | "Do my morning brief" | Yesterday's list is put away. One to three tasks are suggested, and you pick. |
| Once a week | "Let's do my weekly review" | Ten minutes of short questions, see below. |
| Any time | "File my inbox" | Captures become tasks, notes or journal entries. |

### The weekly review

At most twelve questions, less when the week was quiet:

- **Old tasks**: keep, in a month, waiting for someone, or let it go.
- **Tasks that could be easier**: "This one could become three, shall I?" It offers to split, order or group.
- **Quiet projects**: still active, on pause, or done.
- **Notes of the week**: it links them, and offers to make a task of one, split another or merge two.

With you there, it is a conversation. If you are not, up to five questions wait on the **Assistant** page, and you answer with a tap. Each decision is saved alone, so each can be undone.

### Schedule it

Use your assistant's own scheduler, with a prompt that says it all:

> In my vault, read `AGENTS.md` and follow `.hyvault/skills/morning-brief/SKILL.md`. Save on the `main` branch.

- **Claude Code, in the cloud**: type `/schedule` and give it this prompt and your vault's repository. Name the branch as above: otherwise it saves on a branch of its own, which the dashboard does not show. [Its documentation](https://code.claude.com/docs/en/routines).
- **On a computer that stays on**: call your agent from cron. For Claude Code, `claude -p "THE PROMPT" --permission-mode acceptEdits --allowedTools "Bash(git *)" "Bash(hyvault *)"`, run from the folder of your vault. [Its documentation](https://code.claude.com/docs/en/headless).

Try the prompt once by hand before you schedule it.

### Make it yours

- **Your rules.** A sentence in `AGENTS.md`, under **My rules**, is enough. It wins over what hyvault says. [What the assistant may do](contract.md) without one.
- **Your own jobs.** Write a page such as `skills/plan-my-class/SKILL.md` at the root of the vault, and name it in `AGENTS.md`. [The skills that come with hyvault](agents.md#skills) are examples.
- **Your other tools.** The vault is plain Markdown in Git: any editor can open it. `hyvault check` says if something does not follow [the format](../cli/src/hyvault/files/rules.md).

### Let your computer find links

A nightly job can [find related notes, themes and papers](cli.md#related-notes-themes-and-papers), and [draw a map](cli.md#map) of your notes. It runs on your computer, and your notes stay there.

### Keep it up to date

The Android app offers its updates itself. For the rest, [an update](operations.md#update-your-installation) takes a few commands. The format of your files stays the same, or is converted for you.
