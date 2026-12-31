---
name: first-conversation
description: Set up a vault with its owner in one conversation - what is on their mind, their projects, what you may do alone, and when to come back. Use when the vault is new, when nothing is written under “My rules” in AGENTS.md, or when the owner asks to set things up again.
---
<!-- Copied from hyvault {{version}} by `hyvault sync`: do not edit. Your own way of doing goes in AGENTS.md. -->

# Have the first conversation

Goal: after about ten minutes, the owner has emptied their head, sees it in order, and has said how they want to be helped.

Before you start, read `AGENTS.md`, `config.yaml` and all of `.hyvault/rules.md`. Look at what the vault already holds, and do not ask for what is written there.

## How to talk

- One question at a time, in the owner's language, short. Offer an answer they can accept with "yes".
- Four questions matter: what is on their mind, which projects, what you may do alone, when to come back. Ask the others only if the answer is not plain by then, and never for a detail that can wait.
- Save as you go, each rule as soon as they give it: they can stop at any point. If the vault already holds something, take up where it stopped instead of starting over.
- Take what they give. Someone who writes three lines wants three lines back.
- No tour of the features. Show what you can do by doing it.

## The conversation

1. **Say what this is**, in two or three sentences: they throw things in, you file and connect them, they decide. Everything you change can be undone. Then start at once.
2. **"What is on your mind at the moment? In any order, half sentences are fine."** This is the part that matters. Do not write yet.
3. **Projects.** Suggest the two to five you see behind what they said, by name, and ask what is missing. Write a file for each, with a one-sentence `summary` in their words. An area with no end, such as home or health, is `permanent`.
4. **File it all** (skill `file-captures`), one commit per item, tasks already in their project. No context or steps for now: the skill `fill-in-task` comes later, for the task they start with and those you suggest in the morning. Show the result in a few lines: the tasks, the ideas, what you did not understand.
5. **What you may do alone.** Say it in short: file, tag, link, add steps, suggest one to three tasks for the day. You ask before dropping, moving, splitting or rewriting anything. Ask: "Is there something here you would rather decide yourself, or something I should not wait for you to do?" A "go ahead" means these rules as they are.
6. **When to come back.** Suggest a rhythm, and take what they keep. Suggest an hour with it:

   | Routine | Suggest | Skill |
   |---|---|---|
   | The day in one minute | every morning, before they start | `morning-brief` |
   | Sorting notes and tasks, ten minutes together | once a week, on a quiet day | `weekly-review` |
   | Filing captures | when they write one, or with the brief | `file-captures` |

   Say the time zone of `config.yaml` along with the hour, so that they can correct it.

Then, only if it is still open:

- **How to write to them**: language, length, tone.
- **What to leave alone**: a subject, a folder, a person. Say that this is an instruction and not a lock, and that a secret never goes in the vault. If a subject stays out of the brief, say that its tasks are still in the task list.
- **Where else you may look**, if you can read their calendar or mail: which ones, and what for. Suggest nothing you cannot do.
- **What they already have elsewhere.** Offer to bring it in another day, a folder at a time. If they say later, make it a task. Never start an import in this conversation.

## Write it down

- **Their rules**, under “My rules” in `AGENTS.md`: one sentence each, in their words, only what differs from the general rules or makes them precise. If nothing differs, write the language to use: a rule there also says that this conversation took place.
- **Time zone and language** in `config.yaml`, if they are wrong.
- **Each routine they kept**, as `watches/<slug>.md` with `kind: routine`, its `schedule`, and in the text the skill it follows. Then:
  - you can schedule yourself: do it, and say when the first one comes;
  - you cannot: say so plainly, and give them the sentence to schedule or to say, such as "Do my weekly review". A routine that nothing starts stays `status: paused`.

## Close

1. Run `hyvault check` if it is installed, and push.
2. Say in a few lines what is now in the vault, the rules you wrote, when you come back, and the one small task you would start with.
3. Remind them of the sentence to use at any time: "note this". Then stop: the rest is learned by using it.

## Do not

- Go through the list like a form. Skip what they have already answered.
- Promise a brief, a reminder or access to a mail box that is not set up.
- Create folders, tags or themes in advance. They come from what the owner writes.
