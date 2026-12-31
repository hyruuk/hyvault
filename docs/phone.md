# hyvault on your phone

The Android app opens your whole vault: read, write, search, tick, answer your assistant and undo, as on a computer. Its widget keeps today's tasks on your home screen. It talks straight to your private repository on GitHub, with nothing to host and nothing in between. The dashboard in the browser is another way in, [on your computer](../README.md#run-locally) or [online](../app/MOBILE.md): neither needs the other, and GitHub keeps them in step.

![The phone app, in dark and light, with example data](images/phone.png)

- [Install it](#install-it)
- [What it can do offline](#what-it-can-do-offline)
- [Photos](#photos)
- [The key](#the-key)
- [The widget](#the-widget)
- [Updates](#updates)

## Install it

Your vault has to be in a private repository on GitHub, as [`hyvault init --github`](start.md#1-create-your-vault-on-github) makes it. You need Android 13 or later.

**With your assistant.** On your computer, tell it "Put hyvault on my phone". It follows [this skill](../cli/src/hyvault/files/skills/connect-phone/SKILL.md).

**By hand:**

1. On the phone, open [the latest version of hyvault](https://github.com/hyruuk/hyvault/releases/latest) and download `hyvault-X.Y.Z.apk`.
2. Open the file. Android asks once whether your browser may install apps: you can turn it off again afterwards.
3. Open **hyvault**. Enter your repository, as `owner/my-vault`, then **Make the key on GitHub**. The page is already filled in: choose **Only select repositories**, pick your vault, generate the key and copy it.
4. Paste it in the app, then **Open**. In **Settings → Widget and connection**, place the widget on the home screen.

## What it can do offline

The app keeps a copy of your vault on the phone, and downloads it again only when it has changed. Without a connection you can read, search, capture, tick, edit your notes and tasks, take photos and write to your assistant. All of it is kept on the phone and sent when the connection returns, even with the app closed.

**If a file changed elsewhere meanwhile**, both changes are put together by themselves. Where you and someone else rewrote the same passage, both versions stay in the note, one after the other, and the app tells you. Nothing is dropped. For a single value, such as a due date, yours counts, and the app shows the other one. A file deleted elsewhere comes back with your changes, one that moved gets them in its new place.

Only undoing a change of your assistant, and refusing one of its links or papers, need a connection.

## Photos

Open a note and tap the camera. The photo goes at the end of the note, or where you are writing if you are editing it. It is made lighter first, to about half a megabyte, and loses what the camera wrote in it: the place, the time, the device. It is not in your gallery.

Photos are files of your repository, in `attachments/`. They are left out of the copy that the app downloads after each change, so they cost data only once, when you open their note. The ones you have opened stay readable offline. A photo that you no longer want has to be deleted on GitHub or on your computer.


## The key

- It opens one repository, yours, to read and write its files. Not your account, not your other repositories.
- It stays on the phone, encrypted by Android. The pages of the app never see it.
- GitHub ends it after a year. The app then says so: make a new one the same way, in **Settings → Widget and connection → Change**.
- **If you lose your phone**, delete the key in [your GitHub settings](https://github.com/settings/personal-access-tokens). The app can then neither read nor write your vault. The copy already on the phone is protected by your screen lock.
- **Disconnect**, in the same place, erases the key, the copy, the photos and the settings from the phone. Let it send what you wrote offline first.

Everything is in the copy, entries marked private or confidential included. It stays in the app's own storage, out of Android backups.

## The widget

Hold your home screen and choose Widgets, or use the button in the app's settings.

Everything about it is set in the app: dark or light colours, spacing, which pictures to show and how often they change, one to ten tasks for today, reminders and ideas under them, tasks to hide on this phone, the lock screen and sync. The top of the screen shows the widget as it is. A choice is kept as soon as you make it, and stays on the phone.

It refreshes about every twenty minutes, when you change something in the app, and when you tap its arrow. **Live** follows every change instead: it checks about every 12 seconds, which uses data and battery. Stop it from its notification. Android may delay updates while the phone sleeps.

### Pictures

Resize the widget to about 250 dp tall or more. It shows one picture above the tasks. Use ‹ and › for instant changes, or tap the sun logo to open the gallery. Swipe left for the next picture or right for the previous one, then tap to close. [Android reserves horizontal home screen gestures](https://developer.android.com/develop/ui/views/appwidgets/overview) for navigation. Double-tap the header for Today. Scroll the full task titles separately below. The magnifier opens [the search](#search). The refresh button requests a sync even when Live is off. Highlights and the expanding wake depend on launcher and power settings. The dashboard has full motion including moving planets. Phone targets stay fixed. The lock screen notification stays independent.

One tap on a mark opens what it stands for. Its name shows while the page loads.

| Picture | Opens |
| --- | --- |
| Zen horizon, Zen garden, Project orbits | The project |
| Nodes graph, Idea resurfacing | The note |
| Knowledge universe | The theme |
| Knowledge growth | The notes of that branch, or its only note |
| Week comparison, Activity heatmap, Workload tide | The tasks of that day, or its only task |

A day without tasks only shows its date. Beside the drawing, a tap shows the name of the picture. The boat has a single note, which opens from anywhere in the picture. A grid selects the nearest mark, so small or overlapping nodes can be hard to distinguish. The phone knows a mark by a reference, like a task, so a tap still works after the vault has changed.

In the phone app, under **Pictures**, tap a name to add it or leave it out, and choose how often they change: never, 20 minutes, 1 hour, 6 hours or 1 day. The browser's own timer is independent.

The phone keeps the latest titles and drawings in the app's own storage. It starts at the first selection and rotates locally. Manual navigation restarts the interval. Syncing the same selection preserves the current view. An interval or selection change starts a new cycle. Android may defer updates when the app is asleep. Missed intervals are counted on the next update.

### Finish or open a task

Each task has a circle. Tick it to finish the task, as Done does in the dashboard. The tick shows at once and is saved after about four seconds: tap again before that to take it back. Later, restore the task from the dashboard. Without a network, the tick waits on the phone and is sent when the connection returns, with the day you made it. A recurring task moves to its next date.

Tap the text once to open the task, with its context and steps. Steps written `- [ ]` can be ticked there.

A task that is private or tagged `no-widget` never appears there. Each tick is a commit `app: done task "…"`. The phone knows a line by a reference computed from its file name, never the name itself. The lock screen has no circles.

### Reminders and ideas

Under today's tasks, the widget lists your assistant's own note, then what is due soon, what matters and what you could do. This sends the titles of tasks you have not picked: turn off **Reminders and ideas** in the phone app to stop it, or hide a single task there. [How the lines are chosen](agents.md#sticky-note-for-the-phone).

### Search

The magnifier opens a field with the keyboard ready, and results appear below it as you type, with the same rules as the search page. Tap one to open it. The keyboard's search key opens the search page.

### Lock screen and privacy

Turn on **Today's tasks as a notification** for a compact reminder. Titles are hidden by default. **Show their titles before unlocking** exposes your task list to anyone holding the phone. Then tap **Notification settings**. Allow notifications and check the Today channel. If you have enabled visible titles, the first task becomes the collapsed heading and the remaining titles share a second line. Swipe down to expand the list. Android and the device lock screen control expansion and available space. Apps cannot force the expanded layout.

If your phone accepts widgets on its lock screen, hyvault shows a compact layout there, with tasks only. Check what is visible while locked before using real data. Other hosts may show the full home layout. See [Android host availability](https://android-developers.googleblog.com/2025/03/widgets-on-lock-screen-faq.html). On the [Moto G Stylus 5G 2024 with Android 15](https://help.motorola.com/hc/3518/15/pdf/help-moto-g-stylus-5g-2024-15-na-en-us.pdf#page=227), open Settings → Home & lock screen → Lock screen → Customize lock screen. Tap the notification preview and choose List. Check Privacy if titles are hidden.

The widget never shows private, confidential or `no-widget` entries. The app itself holds [your whole vault](#the-key). A picture can show the names of notes, projects and themes, and the boat writes the title of its note on the water, in plain view on your home screen. Turn off **Names in the pictures** to hide them.

## Updates

The app looks at [the public versions of hyvault](https://github.com/hyruuk/hyvault/releases) a few times a day. When there is a new one, the widget shows **Update**, and the app's settings **Install the update**. You also get a notification, if you allow them. The app downloads the new version and Android asks you to confirm. This request carries no key and says nothing about you or your vault. The app accepts an update only when it has the same signature as itself.

To look at once: **Settings → Widget and connection → Refresh now**.

**From an app you built yourself, or got with version 1.0.0 or earlier.** It has another signature, so Android does not replace it. Disconnect it, uninstall it, then install the public one and place the widget again. Your vault does not change. Send what waits on the phone first: open the app once with a connection.

### Build it yourself

You can build the app on a computer with Linux (x86_64), at the root of your clone of hyvault:

```sh
bash android/build-local.sh
```

The first time, it downloads several hundred megabytes of Android tools into your cache and asks you to accept their licences. On another system, open the `android` folder in Android Studio, after `npm ci && npm run app` in `app`. Send the `.apk` to your phone. An app you built looks for no update: build a newer one on the same computer, since each one signs with its own key, and keep `~/.android/debug.keystore` backed up.
