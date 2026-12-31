---
name: fill-in-task
description: Give a task the context and the small steps that make it easy to start. Use when creating a task, before suggesting one for the day, or when the owner asks for help with a task.
---
<!-- Copied from hyvault {{version}} by `hyvault sync`: do not edit. Your own way of doing goes in AGENTS.md. -->

# Fill in a task

Goal: the owner opens the task on their phone and knows where to begin.

Before you start, read `AGENTS.md` and “The text of a task” in `.hyvault/rules.md`: it has the layout and what never to write.

## Steps

1. **Read the task** and leave it alone if it already has its context and steps, or is marked `review: obsidian`.
2. **Gather what is known**, in this order, and stop when you have enough: the project's file, the notes and journal days that speak of it, the tasks before and after it, then the places you can read outside the vault (mail, calendar, documents). Keep the links.
3. **Write the context** in two or three sentences: why, for whom, where it stands, with the links. Leave out what the title already says.
4. **Write three to six steps**, or a single first one when the task is too big and should rather be split (skill `organize-tasks`). The first takes a few minutes and needs nothing: open a file, find a number, write one line. Each step starts with a verb and can be ticked without wondering.
5. **Mark every guess** `(to confirm)`, in the owner's language. If you know nothing at all, write only a first small step.
6. **Read it again as the owner would**: about ten lines, their words first and unchanged, nothing secret.
7. **Save**, one commit per task: `{{agent}}: add steps to "order the seeds"`. Change `updated` only if the task itself moved: otherwise an old task would look recent, and the weekly review would miss it.

## Example

```markdown
The seeds for this spring, before it is too late.

## Context
For the two beds behind the house. Last year's list is in [[Spring garden]]. The shop needs about ten days (to confirm).

## Steps
- [ ] Open last year's list and cross out what did not grow
- [ ] Measure the two beds
- [ ] Order from the catalogue
```

## When the steps are ticked

- All of them: ask whether the task is finished, with `choices: [Finished, Not yet]`. Do not finish it yourself.
- One looks done and is not ticked: say so, do not tick it.
- One waits for someone or needs its own date: make it a task of its own, with `after`.
