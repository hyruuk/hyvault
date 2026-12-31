---
name: organize-tasks
description: Make the list of tasks easier to act on - split what is too big, put steps in order, group what goes together, clear up vague titles, find what is missing. Use once a week as part of the review, when a project feels stuck, or when the owner asks to tidy or reorganize tasks.
---
<!-- Copied from hyvault {{version}} by `hyvault sync`: do not edit. Your own way of doing goes in AGENTS.md. -->

# Organize tasks

Goal: each open task says what to do, is small enough to start, and sits in the right order. You suggest the shape, the owner decides.

Before you start, read `AGENTS.md`, and in `.hyvault/rules.md` “The contract”, “Task” and “Question”.

## Look

Take one project, or the open tasks without a project. Read its file, its open tasks and those finished lately. Leave out what is marked `review: obsidian`. Look for:

| You see | It usually helps to |
|---|---|
| a task that takes more than an afternoon, or hides several with "and" | split it in two to four, the first one small |
| tasks that must happen in order | chain them with `after`: only the first one shows, then the next |
| a title without a verb or an object ("Garden", "the thing for Ada") | give it one that says what to do |
| several tasks for the same place, person or call | make one task with steps |
| tasks that speak of the same thing and have no project | give them that project, or suggest a new one if there are three or more |
| a project with no open task | ask what comes next, or whether it is finished |
| a task that waits for someone | `waiting`, with `waiting_on` |
| a step nobody wrote down that blocks the others | suggest it, marked as your idea |

## Do

1. **Alone**: `project` when it is obvious, two tasks that clearly say the same thing merged into one, context and steps (skill `fill-in-task`).
2. **Everything else is a suggestion.** Show the result, not the method, so that a "yes" is enough:

   > "Sort out the garden" could become three: *Measure the two beds*, then *Order the seeds*, then *Plant*. Only the first would show for now.

   `choices: [Do it, Only split it, Leave it]`
3. **Three suggestions at most in one go**, those that unblock the most. The rest can wait for another week.
4. **Apply** in one commit per suggestion accepted:
   - Split: the first part keeps the file, its text and its `created`. The others are new tasks with the same `project`, and name the first in their context as `[[slug]]`. Add `after` only if they must wait for it.
   - New title: change `title` only. The file name stays, so links still work.
   - Chain: `after` on each later step, never a loop.
   - Group: one file keeps all the texts, the others are deleted in the same commit, the links and the `after` that named them are repointed.
5. **Say it in one line**, with what to do first.

## Do not

- Set a `due` or a `priority` the owner did not give.
- Split what is already easy to start, or add steps to look thorough.
- Pick for today: that is for the owner.
- Suggest again what they refused.
