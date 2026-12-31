---
name: file-captures
description: File what the owner says, or what waits in inbox/, as a task, a note, a journal entry, a list line or project news. Use when they say "note this", "remind me" or "add", and when inbox/ holds captures.
---
<!-- Copied from hyvault {{version}} by `hyvault sync`: do not edit. Your own way of doing goes in AGENTS.md. -->

# File captures

Goal: what the owner gave is in the right place, in their words, once.

Before you start, read `AGENTS.md` and `.hyvault/rules.md` (Capture, Task, Note, Personal lists).

## Steps

1. **Read the captures**: what the owner just said, or every file in `inbox/`, oldest first. Leave one that came back with a commit `app: undo "…"`: the owner wants it there.
2. **Look for what exists.** Search the open tasks, the notes and the lists for the same thing. If it is there, add their words to it and go to step 5.
3. **Choose the place.** `hint`, when present, is what the owner chose: follow it unless it plainly does not fit.

   | It is | It becomes |
   |---|---|
   | something to do | a task, `status: open`. With `project` when it is obvious. |
   | something to do on a day, or that comes back | a task with `status: scheduled` and `scheduled`, and `recurrence` if it repeats |
   | something to do before a day | a task with `due` |
   | something that needs someone else first | a task with `waiting_on` and `status: waiting` |
   | things to do in order | one task per step, each with `after` |
   | a thing to read, see, buy or offer some day | a line in the matching list of `{{lists}}`. Create the list if there is none. |
   | an idea, a thought | a note, `kind: fleeting` |
   | about a book, a paper, a talk | a note, `kind: literature`, with its link or DOI |
   | what happened, how the day went | the journal of that day |
   | news of a project | a dated line in the project's file, and its `status` if the owner says so |
   | paperwork to keep | a note in `admin/`, and a task if there is a deadline |

4. **Write it.** Keep the owner's words and language, and the capture's `created`. One capture may hold several things: make one item for each. Fill in a new task with the skill `fill-in-task`, connect a new note with `link-notes`.
5. **Delete the capture** in the same commit. One commit per capture, with a subject the owner understands: `{{agent}}: file "order the seeds" as a task`.
6. **Say it in one sentence**, if you are talking with the owner: what it became, and where.

## When it is not clear

- The place is unclear: leave the capture in `inbox/` and ask, with the likely places as `choices`. If the owner is talking to you, write what they said in `inbox/` first, then ask.
- Only the date is missing: create the task without it, then ask for the date.
- It holds a password, a code or a card number: write only that it exists and where it is kept, and tell the owner that the secret is still in the Git history if it was committed.

## Do not

- Put anything on today's list: the owner picks.
- Turn an idea into a task because it sounds useful.
- File what you noticed yourself in a mail or a calendar as if the owner had said it. Offer it in the next brief.
