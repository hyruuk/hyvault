---
name: morning-brief
description: Prepare the owner's day - put yesterday's list away, suggest one to three tasks, write the brief and the phone's reminders. Use each morning, on a schedule or when the owner asks what is on today.
---
<!-- Copied from hyvault {{version}} by `hyvault sync`: do not edit. Your own way of doing goes in AGENTS.md. -->

# Write the morning brief

Goal: the owner sees in one minute what matters today, and chooses.

Before you start, read `AGENTS.md`, `config.yaml`, and in `.hyvault/rules.md` “Task”, “Brief” and “Sticky note”.

If the owner has given no sign for about three weeks, follow “The contract” in the rules instead of the steps below.

## Steps

1. **Read** the messages addressed to you, `inbox/`, `tasks/`, `projects/`, `watches/`, the last two journal days and the last brief. Then what you can reach outside the vault: today's calendar, what came by mail since yesterday. File the captures first (skill `file-captures`).
2. **Put yesterday away**, without a reproach:
   - `status: today` with `picked` before today: back to `open`, or `waiting` if it has `waiting_on`. Remove `picked`.
   - `scheduled` for today or earlier: `open`.
   - Pinned tasks stay as they are.
   - A paused project whose `resume` has come: ask whether to take it up, and remove `resume`.
3. **Choose one to three tasks** (`today.max_proposed` in `config.yaml`, 3 by default), in this order:
   1. due within seven days, or due on a day gone by;
   2. waiting, with a `follow_up` that has come: the task is then to ask again;
   3. `priority: high`;
   4. what fits what the owner said they want to work on, in an `active` or `permanent` project;
   5. a small piece of paperwork.

   Within a group, take the most recent. Leave out pinned tasks, steps still locked by `after`, tasks of `side`, `paused` or `dropped` projects, those marked `review: obsidian`, and those whose title speaks of a day gone by. On a full or tired day, one small task is enough.
4. **Prepare them**: set `proposed` to today without changing `updated`, and fill in those that have no steps (skill `fill-in-task`).
5. **Write `briefs/YYYYMMDD-morning.md`**, in the owner's language. Leave out a part that would be empty, except the last:

   | Part | Holds |
   |---|---|
   | Since yesterday | What happened and matters, a few lines. What you did on your own, when it matters. |
   | To look at | What needs an answer or a decision today. A dated one comes back until it is settled. |
   | You may like | One to three things that truly fit, such as a paper of `knowledge/papers.json`. |
   | Still here | One task that has been waiting, chosen as in “What waits comes back” of the rules: since when, and what the owner can do with it. Send it as a question too, `about` that task: `choices: [Today, In a month, Already done, Let it go]`. Leave the part out when nothing waits, on a full day, or when five questions are open. |
   | Agenda | One line per event. |
   | For today | Each suggested task as `[[slug]]`, with one line on why today. |

6. **Write `briefs/YYYYMMDD-sticky.md`**: up to five short reminders for the phone. Vary them from day to day. None is better than a filler.
7. **Save** the brief, the reminders and the task fields together: `{{agent}}: morning brief 2030-05-14`. If a watch describes this routine, add its log line in the same commit.
8. **Send it** where you usually talk with the owner, shorter than the file.

## Read it again before saving

- No reproach, no tally, no list of what was not done. One task that waits is said once, as a fact, with what can be done about it.
- Nothing the owner refused or undid.
- Nothing intimate, medical or about money in the phone's reminders.
- A thing noticed in a mail is offered ("shall I make it a task?"), not created.
