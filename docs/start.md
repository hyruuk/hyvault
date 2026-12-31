# Set up your vault

From nothing to an assistant that keeps your notes and tasks in order. Allow about half an hour, ten minutes of which are a conversation. You can stop after any step: each one is useful alone.

[Try the demo](https://hyruuk.github.io/hyvault/) first if you want to see where this leads. Everything in it is invented.

1. [Create the vault](#1-create-the-vault)
2. [Open the dashboard](#2-open-the-dashboard)
3. [Connect an assistant](#3-connect-an-assistant)
4. [Have the first conversation](#4-have-the-first-conversation)
5. [Choose a rhythm](#5-choose-a-rhythm)
6. [Live with it](#6-live-with-it)
7. [Take it on your phone](#7-take-it-on-your-phone)

## 1. Create the vault

Your vault is a folder of text files in a private repository of your own. hyvault, the tool, stays apart: your notes never go into it.

You need Git, the [GitHub CLI](https://cli.github.com), [uv](https://docs.astral.sh/uv/) and Node.js 24. Choose your [time zone](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones), and `--language fr` for headings in French.

```sh
gh auth login
git clone https://github.com/hyruuk/hyvault.git
uv tool install ./hyvault/cli
hyvault init my-vault --timezone Europe/Paris --github
hyvault use my-vault
```

`--github` creates the private repository and has each change checked. Without it nothing is sent, and the next commands are printed for you.

## 2. Open the dashboard

```sh
cd hyvault/app
npm ci
VAULT_REPO="$(gh api user --jq .login)/my-vault" npm run dev
```

Open [localhost:8788](http://localhost:8788). It is empty, and says what to do next.

Nothing has to be hosted. Each way in works without the others, and GitHub keeps them in step. Take only what you need:

| You want | You need |
| --- | --- |
| Talk to your assistant about your tasks and notes | The vault |
| See, write, search and undo on this computer | The dashboard, as above |
| The same on your Android phone, with a widget | [The app](#7-take-it-on-your-phone) |
| The same in any browser, such as on an iPhone | [The dashboard online](../app/MOBILE.md), optional |

## 3. Connect an assistant

hyvault comes without an assistant. Use one that can **read and write files in a Git repository**. How it is told what to do is the same for all:

- `AGENTS.md`, at the root of the vault, is what it reads first. Your own rules go there.
- `.hyvault/rules.md` has the formats, and [what it may do](contract.md).
- `.hyvault/skills/` has one page per job. [The list](agents.md#skills).

**A coding agent on your computer** is the simplest start. Open it in the folder of your vault. Many read `AGENTS.md` by themselves. If yours does not, begin with "Read AGENTS.md".

With **Claude Code**, for example, in another terminal and from the folder that holds both:

```sh
cd my-vault
mkdir -p .claude/skills && (cd .claude/skills && ln -sf ../../.hyvault/skills/* .)   # optional: skills load on their own
claude
```

**An assistant in the cloud** needs access to that one repository, to read and to write. Give it no other. It then works while your computer is off, which suits a morning brief.

Your assistant reads the whole vault, and what it reads goes to the company that runs it. Choose one you trust with your notes.

## 4. Have the first conversation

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

## 5. Choose a rhythm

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

## 6. Live with it

| You say | It does |
| --- | --- |
| "Note this: …" | Files it in the right place, in your words |
| "What is on today?" | Shows today's tasks, and suggests |
| "Help me start this task" | Adds context and small steps |
| "My project is stuck" | Finds what blocks it, and offers a better order |
| "Sort my notes" | Finds a place for those that have none |
| "What goes with this idea?" | Brings back related notes |
| "Undo that" | Takes back its last change |

You can also write from the dashboard: press **C** and type. When it gets something wrong, undo it or say so: it offers one sentence to add to your rules.

To do a job your own way, describe it in `AGENTS.md`: it wins over the skill. For a job of your own, write a page such as `skills/plan-my-class/SKILL.md` at the root of the vault, and name it in `AGENTS.md`.

[The guide](guide.md) shows the dashboard. A nightly job can also [find related notes and themes](cli.md#related-notes-themes-and-papers) on your computer.

## 7. Take it on your phone

The Android app opens your whole vault, and its widget keeps today's tasks on your home screen. It talks straight to your private repository: there is no site to set up. On your computer, tell your assistant:

> Put hyvault on my phone.

It tells you what to tap: you download the app from the public page of hyvault, make a key on GitHub for this repository only, and paste it in the app yourself. It takes about ten minutes, once. [The same by hand, and all that the app does](phone.md).
