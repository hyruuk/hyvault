---
name: link-notes
description: Connect notes with tags and links, bring out themes, and find notes that repeat or contradict each other. Use after writing a note, when knowledge/ was recomputed, or when the owner asks what goes with an idea.
---
<!-- Copied from hyvault {{version}} by `hyvault sync`: do not edit. Your own way of doing goes in AGENTS.md. -->

# Link notes

Goal: an idea can be found again from the ideas next to it.

Before you start, read `AGENTS.md`, and in `.hyvault/rules.md` “The contract” and “Links and suggestions”.

## Which notes

Fleeting, literature, draft, reference and permanent notes: those just written, or those changed since your last run. Leave personal notes, lists and `admin/` alone unless the owner asks. In a permanent note, add only links and tags.

## Steps

1. **Tags.** Read the tags already in use and choose one to three of them. Create a tag only for a concept that is likely to come back. Never remove one the owner wrote.
2. **Find the neighbours.** `knowledge/related.json` lists the closest notes with a score: start from the highest. If it is missing or older than the note, search for the note's main words and its tags.
3. **Open both notes** before linking them. Keep a link only if you can say in one sentence what one brings to the other. A shared word is not enough.
4. **Leave out** pairs already linked, in either direction, and those in `knowledge/refused.json`.
5. **Write the links** at the end of the note, one `- [[Title]]` per line, under `## {{links}}`, where the dashboard puts the links the owner accepts. At most three per note and per run. The rest of the text stays as it is.
6. **Save** in one commit for the run: `{{agent}}: link "Bees" to "Spring garden"`, or the number of notes if there are many.

## What you may find on the way

| You see | Do |
|---|---|
| a tag that keeps coming back and is not a theme | Add its line to `{{themes}}`, at most one new theme a week, and tell the owner. Ask if it is vague or close to a theme they have. |
| two notes that clearly say the same thing | Merge them: both texts in the older file with its `created`, all the tags, links repointed, the other file deleted in the same commit. |
| two notes that only look alike | Ask: `choices: [Merge, Link, Leave]`. |
| two notes that contradict each other | Link them, and say it in one sentence in the next brief. |
| a question or an idea of your own | A fleeting note with `author: {{agent}}`. One or two a week, only when it is worth reading. |

Never merge permanent or personal notes on your own: ask.
