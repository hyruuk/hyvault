# Your assistant

It takes the initiative, tells you what it did, and asks when it is not sure. Each change can be undone with one button. [Connect one](start.md#connect-an-assistant).

## What it may do

| | Does it alone, and tells you | Asks first | Never |
| --- | --- | --- | --- |
| **Your words** | Files what you say, adds context and steps | Rewriting an unclear passage | Replaces your text without being asked |
| **Its ideas** | Writes a note marked as its own | | Writes in your permanent notes |
| **Links and themes** | Links, tags, creates a theme, merges two notes that say the same | When it is only a guess | Offers again what you refused |
| **Tasks** | Suggests one to three for the day | Setting one aside, moving a deadline, splitting, reordering | Finishes a task for you |
| **Deleting** | A capture once filed, a duplicate once merged | Anything else | Deletes a task or a note without your yes |
| **What has been waiting** | Brings it back, a little at a time | What becomes of it | Lets a task go for you, or reproaches you for it |
| **Interrupting you** | A real deadline | | Presses you for an answer |

After about three weeks away, you get an overview of what is open, and nothing is dropped.

## Your own rules

Write a sentence under **My rules**, in the `AGENTS.md` of your vault. It wins over everything above:

```markdown
- Write to me in French, in short sentences.
- On Mondays, suggest one task only.
- Leave my health out of the brief.
```

When it gets something wrong, undo it or say so: it offers one sentence to add there.

By default it may read the whole vault. A rule is an instruction, not a lock: what must stay unread should not be in the vault.

## A rhythm

| When | Say, or schedule | What happens |
| --- | --- | --- |
| Every morning | "Do my morning brief" | Yesterday's list is put away. One to three tasks are suggested, and you pick. One that has been waiting comes back. |
| Once a week | "Let's do my weekly review" | At most twelve short questions: old tasks, tasks that could be easier, quiet projects, the notes of the week. |
| Any time | "File my inbox" | Captures become tasks, notes or journal entries. |

If you are not there for the weekly review, up to five questions wait on the **Assistant** page. Each decision is saved alone, so each can be undone.

hyvault starts nothing by itself. To schedule a job, use your assistant's own scheduler, with a prompt that says it all. Try it once by hand first.

> In my vault, read `AGENTS.md` and follow `.hyvault/skills/morning-brief/SKILL.md`. Save on the `main` branch.

- **Claude Code, in the cloud**: type `/schedule` and give it this prompt and your vault's repository. Name the branch as above: otherwise it saves on a branch of its own, which the dashboard does not show. [Its documentation](https://code.claude.com/docs/en/routines).
- **On a computer that stays on**: call your agent from cron. For Claude Code, `claude -p "THE PROMPT" --permission-mode acceptEdits --allowedTools "Bash(git *)" "Bash(hyvault *)"`, run from the folder of your vault. [Its documentation](https://code.claude.com/docs/en/headless).

## Skills

A skill is a page of instructions for one job. Your assistant reads it when the job comes up.

| Skill | When |
| --- | --- |
| [first-conversation](../cli/src/hyvault/files/skills/first-conversation/SKILL.md) | The vault is new, or you want to set things up again |
| [file-captures](../cli/src/hyvault/files/skills/file-captures/SKILL.md) | You say "note this", or captures wait in the inbox |
| [fill-in-task](../cli/src/hyvault/files/skills/fill-in-task/SKILL.md) | A task is created, or about to be suggested |
| [link-notes](../cli/src/hyvault/files/skills/link-notes/SKILL.md) | A note is new, or the related notes were computed again |
| [sort-notes](../cli/src/hyvault/files/skills/sort-notes/SKILL.md) | Loose notes need a place |
| [organize-tasks](../cli/src/hyvault/files/skills/organize-tasks/SKILL.md) | Tasks are too big, in no order, or a project is stuck |
| [morning-brief](../cli/src/hyvault/files/skills/morning-brief/SKILL.md) | Every morning |
| [weekly-review](../cli/src/hyvault/files/skills/weekly-review/SKILL.md) | Once a week, for about ten minutes. It uses sort-notes and organize-tasks. |
| [connect-phone](../cli/src/hyvault/files/skills/connect-phone/SKILL.md) | You want your vault and the widget on your Android phone |
| [put-online](../cli/src/hyvault/files/skills/put-online/SKILL.md) | You want the dashboard in any browser, or on an iPhone |

To do a job your way, say so in `AGENTS.md`, or write a skill of your own, such as `skills/plan-my-class/SKILL.md`, and name it there. Keep `.hyvault/` as it is: updates replace it.

With Claude Code, run this again from your vault when an update brings a new skill:

```sh
mkdir -p .claude/skills && (cd .claude/skills && ln -sf ../../.hyvault/skills/* .)
```

[How an assistant finds its way in a vault](developers.md#the-format-of-a-vault)
