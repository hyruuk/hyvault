# Using hyvault

[Set up your vault](start.md) · [Data and assistants](agents.md) · [On your phone](phone.md) · [Online](../app/MOBILE.md) · [Troubleshooting](operations.md)

## Your first five minutes

1. Press **C** and enter “Return the tide gauge”. Choose the task hint and save. This creates a capture.
2. Open **Tasks → Inbox** and turn the capture into a task. Or add a task directly in **Tasks**.
3. Pick **Today** on that task. Open Today and click its title to write in it. Check it off to move the sun.
4. Open **Notes → Reading log**. Save a paper title and a one-sentence summary. On Today, choose **Knowledge growth** and tap the new branch.
5. Press **8** and select today on the calendar to review what you saved.

Changes go to the configured private GitHub branch. Wait for **Up to date** before closing the page. Other devices can refresh to see them. In the browser, saving needs a connection. The [app on your phone](phone.md#what-it-can-do-offline) works without one.

## Find your way

Use these keys outside text fields and dialogs. On a phone the sections are at the bottom of the screen: swipe the names at the top to move within one.

| Section | Key | View | What you can do |
| --- | --- | --- | --- |
| Home | 1 | Today | Finish tasks, answer your assistant, pick from its suggestions and the ideas under them, read the morning brief and check the coming week. |
| Home | 2 | Assistant | Answer its questions, see and undo what it changed, read what its watches found. |
| Tasks | 3 | Tasks | Add work, open a project backlog, schedule a return date or record who you are waiting for. |
| Tasks | 4 | Projects | Review project status and linked files, pause a project or bring it back. |
| Tasks | 5 | Inbox | File captures as tasks, notes or journal entries. Merge duplicates or delete a capture. |
| Notes | 6 | Notes | Browse by theme, kind or tag, write notes and open the reading log. A theme has its keywords, its notes and suggested papers. |
| Notes | 7 | Graph | Explore explicit links and optional similarity edges. Zoom in for more names. |
| Notes | 8 | Memory | Browse dates, filter by file type and follow references to the original files. |
| | / | Search | Find anything by title, tag or text: notes, tasks, projects, journal, messages. Close words come after exact ones, so a typing mistake still finds it. Finished and archived files come last. |

**C** opens Capture. **Ctrl/⌘ + Enter** submits a capture. **R** refreshes the dashboard. **Settings**, in the top bar, has the dark and light colours of this browser, the phone app and the optional email alerts. The capture hints *task*, *idea* and *journal* help you file the item later. *To Assistant* sends a message directly.

## Plan a day

**Easy day** narrows the plan to one task or suggestion. Turn it off to see the rest. Under your tasks, Today lists the same ideas as the phone: your assistant's reminders, what is due soon, what matters and what you could do. Tick one if it is done, or choose **Do today**. A task hidden on the phone stays on the dashboard.

| Action | Result |
| --- | --- |
| Today | Picks the task for the current plan. |
| Pin / Unpin | Keeps the task in Today, ahead of the others, until it is done, set aside or unpinned. |
| Wait | Records a person and an optional follow-up date. |
| Later | Schedules a date to revisit the task. Its deadline is a separate field. |
| Compost | Sets a task aside. Restore brings it back to the backlog. |
| Steps | Tick the `- [ ]` lines in a task's text. Your assistant can prepare them. |
| Done | Records completion. A recurring task also receives its next scheduled date. |
| Keep / Ask | Retain a task under review or send a question about it. |
| Merge / Delete | Merge into a target or remove the file. Earlier versions remain in Git history. |

Actions depend on the task state. Check the row menu or open the task. A due date, scheduled date or watch schedule does not send an alarm by itself. Use a configured assistant for timed actions.

## Explore the landscape

Use the arrows or menu under the picture. Hover for a hint and select a mark to open the corresponding items. **Explore** offers a keyboard alternative on point-based views. On the horizon, select a hill, the progress key or today's completion count.

| View | What to look for |
| --- | --- |
| Zen horizon | Today's completions lift the sun. Each hill represents one active project. Select it to see the open tasks that determine its height. The phone shows up to twelve projects with the most open tasks. |
| Zen garden | Each plant stands for an active project. Its first completion in the past fortnight opens the bud. More completions grow a taller flower. |
| Project orbits | Up to eight active projects. Current tasks and recent completions bring a project closer. |
| Week comparison | Seven days of completions in pink, with the preceding seven in a lighter line. Select a day to compare its count and review its tasks. |
| Activity heatmap | Ninety days of completions, oldest at top left. The ring marks today. |
| Workload tide | Fourteen days starting today. Multiple dates for the same task on one day count once. |
| Knowledge growth | Each branch represents a source type in the reading log. Select a tip for its notes. |
| Knowledge universe | Up to eight galaxies show the largest generated themes. |
| Nodes graph | A sample of up to 26 connected notes from the generated graph. Larger dots have more connections. |
| Idea resurfacing | A paper boat has caught a note. Its name floats below the end of the line. Tap to read it. A dated suggestion takes priority, then matching projects, tags and older material. |

For a specific note on a given day, add a field such as `resurface: '2030-04-15'` to its YAML header. Completion charts use the latest recorded completion per task. Recurring work therefore contributes at most once to each chart.

**Rotate** stores a selection and interval in this browser. Choose manual, 15 seconds, 30 seconds, one minute or five minutes. Rotation pauses during exploration. Reduced motion disables automatic playback. Android has [its own rotation and gesture settings](phone.md#pictures).

[View sample illustrations](../app/public/gallery.png)

## Write

Click in the text of a note, a task, a project or a journal day, and write. There is nothing to open first. It shows its formatting while you write: `**bold**` turns bold, `- [ ]` becomes a circle to tick, `[[Field diary]]` a link. The marks come back when the cursor touches them, and the file keeps exactly the Markdown you typed.

The tools appear under the text with the cursor, **Save** and **Cancel** with the first change. What you have not saved stays on this device, even if you leave the page. To read without changing anything by accident, close the **lock** beside the title. It holds for every page on this device, until you open it again.

| | |
| --- | --- |
| **E** | Write in the open page |
| **Ctrl/⌘ + S**, **Esc** | Save, leave the text |
| **Ctrl/⌘ + B**, **I** | Bold, italic |
| **Ctrl/⌘ + K** or `[[` | Link to a note |
| **Click**, **Alt + Enter** | Open a link, or the one at the cursor |
| **Tab**, **Shift + Tab** | Move a list item in or out |

The buttons under the text do the same. Paste a web address over selected words to link them. To change a link, a picture or a table, put the cursor against it. A circle is saved as soon as you tick it. If the file changed elsewhere in the meantime, both changes are put together. When the same passage was rewritten twice, both versions stay and you are told.

The camera button adds a photo: [how photos are kept](phone.md#photos).

![Writing a note with example data](images/editor.png)

## Build a library

Start with **New note**. Use fleeting notes for ideas, permanent notes for your own synthesis, literature notes for sources, drafts for writing, personal notes for private topics and reference notes for reusable material. Select the personal category explicitly to browse it. A category is an organizational choice. Use the [phone privacy controls](phone.md#lock-screen-and-privacy) to choose what the widget shows.

- Type `[[` to link another note, a project or a task, and pick from the list. Use backlinks to see where it was mentioned. If names collide, use a specific path.
- **Open files** lets you move between drafts. A dot marks unsaved work. Unsaved text stays in this browser if the page closes. It is not in your vault until you save.
- In **Reading log**, choose a paper, book, talk, conference, course or another source. Add the title and summary. Author, speaker, event, DOI or URL and structured sections are optional. The Knowledge growth picture groups them by type, and leaves out private and `no-widget` entries. An existing filename prompts you to open it or choose another title.
- **Graph** draws solid lines for written links. Toggle similarities, personal notes and isolated nodes as needed. Review related notes before accepting or dismissing a suggestion. The full graph can display written links before the small Nodes graph has generated data.
- **Themes** and paper suggestions depend on [generated knowledge files](agents.md#knowledge-files). Open a paper, start a literature note, or dismiss it as read or irrelevant. A note with a Zotero link can open its source in Zotero.

![Recording a paper with example data](images/reading.png)

## Revisit a day

Memory indexes current files using dated fields, dates mentioned in prose, links from journals and briefs, and discussions of tasks or notes. Pick a date, jump between days with entries or narrow the list by type. An item can have several reasons for appearing. Open it to see its current version. Use Git history to recover its exact text on a past date.

## Work with an assistant

The app works on its own. Connect an assistant to the private repository to exchange messages, prepare briefs, suggest tasks and maintain watches. [What it may do](contract.md) is written down, and you can change it. A note marked as its idea is one it wrote itself. The Assistant tab has three parts:

- **To decide** — its open questions and messages. Tap one of the ready answers, choose **Something else…** to write your own, or **Skip**. The first two also show on Today.
- **What changed** — each change it made, newest first, marked *new* since your last visit in this browser. Open one to see the files and the lines that changed. **Undo this change** puts the files back in a new commit. It is not offered once one of them changed again, so later work is never lost. Messages, briefs and watch logs are records and cannot be undone.
- **Watches** — the last result of each one. **Details** has earlier results, the schedule and Pause. A watch that left no result when it should have says so.

To write to it, use Capture (**C**) with *To Assistant*, or comment on a task or a note. The assistant or its scheduler applies the answers and runs the checks. [Set up handoffs](agents.md#change-delivery) or [enable optional email signals](../app/MOBILE.md#optional-email-alerts).
