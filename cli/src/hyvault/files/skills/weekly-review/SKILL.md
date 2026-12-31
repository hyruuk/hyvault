---
name: weekly-review
description: Go through old tasks, quiet projects and notes worth growing with the owner, in about ten minutes of short questions. Use once a week, on a schedule or when the owner asks to tidy up or take stock.
---
<!-- Copied from hyvault {{version}} by `hyvault sync`: do not edit. Your own way of doing goes in AGENTS.md. -->

# Do the weekly review

Goal: the backlog stays true with ten minutes of the owner's time. You prepare, they decide.

Before you start, read `AGENTS.md`, `config.yaml`, and “Question” in `.hyvault/rules.md`.

## Prepare

Gather at most twelve questions, in this order. What does not fit waits for next week, and you do not say how much is left. Leave out what is marked `review: obsidian`.

1. **Old tasks**, six at most: `open` or `waiting`, untouched for `weekly_review.stale_after_days` (30 by default; `updated`, else `created`). First those whose title speaks of a day gone by, then the oldest. Not the pinned ones, nor the steps locked by `after`.
   `choices: [Keep, In a month, Waiting for someone, Let it go]`
2. **Quiet projects**, three at most: `active`, with no change to the project or its tasks for as long. Never `permanent` or `side` ones.
   `choices: [Still active, Pause, Done]`
3. **Notes worth growing**, up to `weekly_review.fleeting_to_offer` (3 by default): recent fleeting notes that connect to others in `knowledge/related.json`. Name the links, and ask whether the owner wants to write a permanent note from one. They write it, not you.
4. **Themes and doubles** that you were not sure about (skill `link-notes`).

## Ask

- With the owner there: one question at a time, short answers welcome ("yes", "drop it", "in two weeks").
- Otherwise: write the first five as questions for the dashboard, one message each, and no more than five open at once, older ones included. They answer when they like. Do not send a reminder.

## Apply

| Answer | Write |
|---|---|
| Keep | `updated` set to now |
| A date | `status: scheduled`, `scheduled` |
| Waiting | `status: waiting`, `waiting_on`, and `follow_up` if they gave a day |
| Let it go | `status: dropped`, `dropped` set to today |
| Pause a project | `status: paused`, and `resume` if they gave a day |
| Done | `status: done` |
| Still active | `updated` of the project set to now |
| No answer | nothing |

One commit per decision, so that each can be undone alone.

## Close

1. **Connect the notes** changed since the last review (skill `link-notes`).
2. **Look at what the owner undid or corrected** this week. If there is a rule behind it, offer the sentence to add to `AGENTS.md`.
3. **Write `briefs/YYYYMMDD-weekly.md`** (`kind: weekly`) in a few lines: what was decided, what you did on your own, what moved forward. No count of what is late.

Letting something go is a normal answer: offer it lightly.
