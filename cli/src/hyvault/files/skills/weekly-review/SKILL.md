---
name: weekly-review
description: Sort the week's notes, tidy and reorganize tasks, and look at old tasks and quiet projects with the owner, in about ten minutes of short questions. Use once a week, on a schedule or when the owner asks to tidy up or take stock.
---
<!-- Copied from hyvault {{version}} by `hyvault sync`: do not edit. Your own way of doing goes in AGENTS.md. -->

# Do the weekly review

Goal: notes and tasks stay clear with ten minutes of the owner's time, and nothing gets buried by accident. You prepare, they decide.

Before you start, read `AGENTS.md`, `config.yaml`, and “What waits comes back” and “Question” in `.hyvault/rules.md`.

## Prepare

Gather at most twelve questions, in this order. What does not fit waits for next week. If older tasks are left, say so in a few words and offer to go on, without a number. Leave out what is marked `review: obsidian`.

1. **Old tasks**, six at most: `open` or `waiting`, untouched for `weekly_review.stale_after_days` (30 by default; `updated`, else `created`), or whose `due` has passed. First those with a date gone by, in `due` or in the title, then the oldest. Say since when each has been there. Not the pinned ones, nor the steps locked by `after`.
   `choices: [Keep, In a month, Waiting for someone, Already done, Let it go]`
2. **Quiet projects**, three at most: `active`, with no change to the project or its tasks for as long. Never `permanent` or `side` ones.
   `choices: [Still active, Pause, Done]`
3. **Tasks that could be easier**, two at most: one to split, to put in order or to group (skill `organize-tasks`). Start with a project the owner worked on this week.
4. **Notes of the week**, up to `weekly_review.fleeting_to_offer` (3 by default): those without a place, or that others lean on (skill `sort-notes`).
5. **Themes and doubles** that you were not sure about (skill `link-notes`).

A quiet week has few questions. Do not fill up to twelve.

## Ask

- With the owner there: start with one good thing that moved this week, then one question at a time, short answers welcome ("yes", "drop it", "in two weeks").
- Otherwise: write the first five as questions for the dashboard, one message each, and no more than five open at once, older ones included. They answer when they like. Do not press: a task left without an answer comes back in a later review.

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
| Yes to a new shape for a task, or a place for a note | what the skill says |
| No answer | nothing: the task comes back in two weeks or more |

One commit per decision, so that each can be undone alone.

## Close

1. **Connect the notes** changed since the last review (skill `link-notes`).
2. **Look at what the owner undid or corrected** this week. If there is a rule behind it, offer the sentence to add to `AGENTS.md`.
3. **Write `briefs/YYYYMMDD-weekly.md`** (`kind: weekly`) in a few lines: what was decided, what you did on your own, what moved forward. No tally of what did not.

Letting something go is a normal answer: offer it lightly.
