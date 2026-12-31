# hyvault on your phone

The Android app opens your whole vault: read, write, search, tick, answer your assistant and undo, as on a computer. Its widget keeps today's tasks on your home screen. It talks straight to your private repository on GitHub, with nothing to host and nothing in between.

![The phone app, in dark and light, with example data](images/phone.png)

- [Install it](#install-it)
- [What it can do offline](#what-it-can-do-offline)
- [The key](#the-key)
- [The widget](#the-widget)
- [Updates](#updates)

## Install it

Your vault has to be in a private repository on GitHub, as [`hyvault init --github`](start.md#1-create-the-vault) makes it. You need Android 13 or later.

**With your assistant.** On your computer, tell it "Put hyvault on my phone". It follows [this skill](../cli/src/hyvault/files/skills/connect-phone/SKILL.md).

**By hand:**

1. On a computer with Linux, at the root of your clone of hyvault, build the app and put it in your vault's repository:

   ```sh
   bash android/build-local.sh --publish owner/my-vault
   ```

   The first time, it downloads several hundred megabytes of Android tools into your cache and asks you to accept their licences. On another system, open the `android` folder in Android Studio, after `npm ci && npm run app` in `app`.
2. On the phone, open the address it prints, signed in to GitHub, and download the `.apk`. Android asks once whether your browser may install apps.
3. Open **hyvault**. Enter the name of your repository, then **Make the key on GitHub**. The page is already filled in: choose **Only select repositories**, pick your vault, generate the key and copy it.
4. Paste it in the app, and open your vault. In **Settings → Widget and connection**, place the widget on the home screen.

## What it can do offline

The app keeps a copy of your vault on the phone, and downloads it again only when it has changed. Without a connection you can read and search everything, capture a thought, and tick a task on the widget. What you captured and ticked is sent when the connection returns. To edit a note or a task, you need a connection. A text you could not save stays open.

## The key

- It opens one repository, yours, to read and write its files. Not your account, not your other repositories.
- It stays on the phone, encrypted by Android. The pages of the app never see it.
- GitHub ends it after a year. The app then says that GitHub refused it: make a new one the same way, in **Settings → Widget and connection → Change**.
- **If you lose your phone**, delete the key in [your GitHub settings](https://github.com/settings/personal-access-tokens). The app can then neither read nor write your vault. The copy already on the phone is protected by your screen lock.
- **Disconnect**, in the same place, erases the key, the copy and the settings from the phone.

Everything is in the copy, entries marked private or confidential included. It stays in the app's own storage, out of Android backups.

## The widget

Hold your home screen and choose Widgets, or use the button in the app's settings.

Everything about it is set in the app: dark or light colours, spacing, which pictures to show and how often they change, one to ten tasks for today, reminders and ideas under them, tasks to hide on this phone, the lock screen and sync. The top of the screen shows the widget as it is. A choice is kept as soon as you make it, and stays on the phone.

It refreshes about every twenty minutes, when you change something in the app, and when you tap its arrow. **Live** follows every change instead: it checks about every 12 seconds, which uses data and battery. Stop it from its notification. Android may delay updates while the phone sleeps.

### Pictures

On Today, use the arrows or menu under the landscape. Rotate sets an interval and selection for this browser. Hover or tap a mark to explore its notes, tasks or projects. The Explore menu also works with a keyboard. Reduced motion disables automatic playback and animation.

On Android, resize the widget to about 250 dp tall or more. It shows one picture above the tasks. Use ‹ and › for instant changes, or tap the sun logo to open the gallery. Swipe left for the next picture or right for the previous one, then tap to close. [Android reserves horizontal home screen gestures](https://developer.android.com/develop/ui/views/appwidgets/overview) for navigation. Double-tap the header for Today. Scroll the full task titles separately below. The magnifier opens [the search](#search). The refresh button requests a sync even when Live is off. Highlights and the expanding wake depend on launcher and power settings. The dashboard has full motion including moving planets. Phone targets stay fixed. The lock screen notification stays independent.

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

The phone stores the latest titles and drawings in app-private storage. It starts at the first selection and rotates locally. Manual navigation restarts the interval. Syncing the same selection preserves the current view. An interval or selection change starts a new cycle. Android may defer updates when the app is asleep. Missed intervals are counted on the next update.

### Finish or open a task

Each task has a circle. Tick it to finish the task, as Done does in the dashboard. The tick shows at once and is saved after about four seconds: tap again before that to take it back. Later, restore the task from the dashboard. Without a network, the tick waits on the phone and is sent when the connection returns, with the day you made it. A recurring task moves to its next date.

Tap the text once to open the task, with its context and steps. Steps written `- [ ]` can be ticked there.

A task that is private or tagged `no-widget` never appears there. Each tick is a commit `app: done task "…"`. The phone knows a line by a reference computed from its file name, never the name itself. The lock screen has no circles.

### Reminders and ideas

Under today's tasks, the widget lists your assistant's own note, then what is due soon, what matters and what you could do. This sends the titles of tasks you have not picked: turn off **Reminders and ideas** in the phone app to stop it, or hide a single task there. [How the lines are chosen](agents.md#sticky-note-for-the-phone).

Older versions of the app keep working with a newer dashboard. Before 0.10 they show at most three rows and every row opens Today. Before 0.14 a line opens on a double tap and has no circle. Before 0.18 a mark of a picture opens Today on a double tap. Before 0.19.1 the boat does not name its note.

### Search

The magnifier opens a field with the keyboard ready, and results appear below it as you type, with the same rules as the search page. Tap one to open it. The keyboard's search key opens the search page.

### Lock screen and privacy

Turn on **Today's tasks as a notification** for a compact reminder. Titles are hidden by default. **Show their titles before unlocking** exposes your task list to anyone holding the phone. Then tap **Notification settings**. Allow notifications and check the Today channel. If you have enabled visible titles, the first task becomes the collapsed heading and the remaining titles share a second line. Swipe down to expand the list. Android and the device lock screen control expansion and available space. Apps cannot force the expanded layout.

If your device offers a lock screen widget picker and identifies itself as a keyguard host, hyvault provides a compact task-only layout. Check what is visible while locked before using real data. Other hosts may show the full home layout. See [Android host availability](https://android-developers.googleblog.com/2025/03/widgets-on-lock-screen-faq.html). On the [Moto G Stylus 5G 2024 with Android 15](https://help.motorola.com/hc/3518/15/pdf/help-moto-g-stylus-5g-2024-15-na-en-us.pdf#page=227), open Settings → Home & lock screen → Lock screen → Customize lock screen. Tap the notification preview and choose List. Check Privacy if titles are hidden.

Unless you turn on `phone_search`, the phone only receives what the widget shows. On v6 and later, the device credential can retrieve labels for the displayed points, including eligible note titles, project names and theme names. The boat writes the title of its note on the water, in plain view on your home screen. Notes without a title use the filename stem. The feed excludes private, confidential and no-widget entries. Turn off **Names in the pictures** in the phone app to receive numbered hints and no title on the water instead. Existing task title and lock screen preferences are independent.

## Updates

Build the new version on the same computer and publish it the same way. An **Update** button then appears on the widget and in the app's settings, with a notification. The app downloads it and Android asks you to confirm. Android refuses an app built on another computer, since each one signs with its own key: keep `~/.android/debug.keystore` backed up, or build with a signing key of your own.

## With a dashboard online

If you [host the dashboard](../app/MOBILE.md), the app can also be only a widget for it: choose **Use a dashboard online instead** when you connect, and enter its address and the two keys of the phone's service token. Pages then open in the browser, and updates come from the dashboard. The phone's keys can only read what the widget shows and finish a task it may show.

There, results under the search field need one line in the vault's `config.yaml`, because it lets the phone's keys read the whole vault:

```yaml
phone_search: true
```

Without it the search opens on the dashboard. Older versions of the app keep working with a newer dashboard.
