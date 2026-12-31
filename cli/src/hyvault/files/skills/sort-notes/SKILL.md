---
name: sort-notes
description: Go through recent notes that have no place yet and offer what each could become - linked, attached to a project, turned into a task or let go. Use once a week as part of the review, after an import, or when the owner asks to sort their notes.
---
<!-- Copied from hyvault {{version}} by `hyvault sync`: do not edit. Your own way of doing goes in AGENTS.md. -->

# Sort notes

Goal: a note written in passing ends up where it will be useful, without the owner filing anything.

Before you start, read `AGENTS.md`, and in `.hyvault/rules.md` “The contract”, “Note” and “Question”.

## Which notes

Fleeting notes, drafts and reading notes, newest first, that show at least one of these: no tag and no link, a title that says nothing ("Idea", a date), several ideas in one note, or something to do inside. Ten at most per run. Leave alone permanent and personal notes, lists, `admin/`, those marked `review: obsidian`, and those you already asked about.

## Steps

1. **Read the note and its neighbours** in `knowledge/related.json`, or search for its main words.
2. **Do alone what is plain**: tags and links (skill `link-notes`), and `project` when the note names one.
3. **Suggest the rest.** Say in one sentence what you see, and offer the answer you would choose first:

   | You see | Offer |
   |---|---|
   | something to do inside | `[Make it a task, Keep as a note]` |
   | a title that says nothing | `[Call it "…", Leave it]` |
   | two or three separate ideas | `[Split it, Leave it]`, with the titles you would give |
   | two notes that say almost the same | `[Merge, Link, Leave]` |
   | an idea that others lean on | whether they want to write a permanent note from it. They write it, not you. |
   | nothing worth keeping, in your opinion | `[Keep, Let it go]` |

4. **Apply each answer in its own commit.** A split keeps every sentence and the note's `created`, and links the parts together. A new title repoints the links to the note. "Let it go" deletes the note: it stays in the history.
5. **Close in two lines**: what found its place, and the link you did not expect.

## Do not

- Move notes into subfolders to look tidy. Links and tags do that work.
- Rewrite a note to make it cleaner.
- Ask about more than five notes in one go, or say how many are left.
