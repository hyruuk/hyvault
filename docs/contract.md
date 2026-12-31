# What the assistant may do

A vault is kept by two: you, and an agent. This page says who does what. The same rules, written for the agent, are in [`.hyvault/rules.md`](../cli/src/hyvault/files/rules.md#the-contract). Yours come first: change anything here by writing it in your vault's `AGENTS.md`.

The idea in one sentence: **it takes the initiative, tells you what it did, and asks when it is not sure but thinks it would help.** That only works because each change is a separate commit that you can undo with one button.

| | Does it alone, and tells you | Asks first | Never |
| --- | --- | --- | --- |
| **Your words** | Files what you say, adds context and steps to a task | Rewriting a passage it finds unclear: it puts its version beside yours | Replaces your text without being asked |
| **Its ideas** | Writes a note of its own, marked as its own | | Passes its idea off as yours, writes in your permanent notes |
| **Links and themes** | Adds links and tags, creates a theme that keeps coming back, points out two notes that disagree, merges two that say the same | When two notes only look alike, or the theme is a guess | Offers again what you refused |
| **Tasks** | Suggests one to three for the day, puts one in its obvious project | Setting one aside, moving a deadline, splitting, renaming or reordering | Fills your day, finishes a task for you |
| **Deleting** | A capture once it is filed, a duplicate once it is merged | Anything else | Deletes a task or a note without your yes |
| **Interrupting you** | A real deadline | | Reminds you of a question you left open |

## Rewriting

Ask it to rephrase, shorten or translate something, and it changes the text. Otherwise your text stays as you wrote it, and a suggestion goes beside it, for you to take or leave.

## When you leave a question open

Nothing happens. It does not decide in your place, and it does not ask again.

## When you have been away

After about three weeks without a sign from you, the next brief is different. Your tasks are most likely still to do, so nothing is dropped or rescheduled. You get an overview of what is open, by project, and a kind word on where to start.

## When it gets something wrong

Undo the change, or say so. It then offers one sentence to add to your rules, as a question you answer with a tap. Once you accept, the sentence goes in your `AGENTS.md`, and counts from then on.

## What it must not read

Nothing is off limits by default: an assistant that keeps the vault reads the vault. If a subject should be left alone, write it under **My rules** in `AGENTS.md`. That is an instruction, not a lock. What must stay unread should not be in the repository.

The phone is a separate matter: `private`, `confidential` and `no-widget` keep a file [out of the widget](phone.md#lock-screen-and-privacy).
