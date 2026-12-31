# Private hosting and Android

The dashboard online is what the phone needs: the widget reads its tasks from it, and opens them there. Without it, your vault, your assistant and the [command line](../docs/cli.md) work as before, and the dashboard still runs [on your computer](../README.md#run-locally).

**The easy way is to do it with your assistant.** On your computer, tell it "Put my dashboard online with me". It follows [this skill](../cli/src/hyvault/files/skills/put-online/SKILL.md): it runs the commands and tells you what to click. You type the secrets yourself, and it never sees them. The same steps by hand are below.

## Host the dashboard

It uses [Cloudflare Pages](https://pages.cloudflare.com) and its sign-in, Access, both free for this use. Cloudflare asks for payment details when you open Zero Trust, even for the free plan. Use your own accounts.

1. Check out the version you want, run `npm ci` in `app`, then `./node_modules/.bin/wrangler login`.
2. Describe your site in `.hyvault/install.json`, in your private data repository. [An example](../docs/operations.md#versions-and-updates). Add `"email"`, the only address that may sign in. `team` is found for you.
3. `python3 scripts/online.py create FILE` makes the project, with an empty page.
4. In Zero Trust → Integrations → Identity providers, add One-time PIN.
5. In Workers & Pages → your project → Settings, choose **Enable access policy**. It protects the address of each version only. Manage it, open the application of the project, delete the `*` in the subdomain of its public hostname and save: it now protects the main address. Then enable the policy again for the versions. [Cloudflare's own steps](https://developers.cloudflare.com/pages/platform/known-issues/#enable-access-on-your-pagesdev-domain). In both applications keep a single policy, Allow, with your exact email.
6. For Android, create a [service token](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/) for the phone in Zero Trust → Access controls → Service credentials. The server accepts one phone credential. Keep the secret in a password manager. Create a separate self-hosted application for the main address with the path `widget`, and a single **Service Auth** policy with that token. Add the client ID to the file as `"widget_client"`. Never allow the service token on the dashboard itself.
7. `python3 scripts/online.py check FILE` says what is still open, then fills in the identifiers of the applications.
8. Create a [fine-grained GitHub token](https://github.com/settings/personal-access-tokens/new) with Contents read and write on your private data repository only. Run `python3 scripts/online.py secrets FILE` and paste it: it stays hidden, and goes to Cloudflare only.
9. Publish with [`update.py`](../docs/operations.md#versions-and-updates), as for any later version.
10. In a private browser window, expect a sign-in on the site and on /api/snapshot. Sign in and try a change you can undo. The API answers on the main address only, so the address of a version cannot read your data. To disconnect the installation, revoke the GitHub token and the service token.

Never set LOCAL_DEV in production.

## Build and update the phone app

Run `bash android/build-local.sh` from the repository root on Linux x86_64. This downloads a JDK, Gradle and Android tools into your local cache. Review the SDK licenses when prompted. Alternatively open android in Android Studio with JDK 17, Gradle 8.9 and Android SDK 35. The script produces a debug APK for personal testing. Keep your signing key private and backed up. For a distributed release, configure your own release signing before the first install.

Install the APK on your device and open **hyvault**. Enter the address of your dashboard, then the client ID and secret of the phone's service token. Then **Place it on the home screen**, or long-press the home screen and choose Widgets.

Everything about the widget is set in that app: dark or light colours, spacing, which pictures to show and how often they change, one to ten tasks for today, reminders and ideas under them, tasks to hide on this phone, the lock screen and sync. The top of the screen shows the widget as it is. A choice is kept as soon as you make it.

![The phone app, in dark and light, with example data](../docs/images/phone.png)

These settings stay on the phone. Colours, spacing and pictures never leave it. The server is told only what changes the text it sends: how many tasks, whether to add reminders and names, and the references of hidden tasks. A new installation starts from the settings once saved in `.hyvault/widget.json` by an older dashboard, if there are any. That file is still used for phones with version 0.14 or earlier of the app, and nothing writes it any more.

The optional lock-screen notification has separate controls for showing titles. Anyone holding the phone may read them when enabled. Live sync opens a foreground service while running. The server checks for a new Git revision approximately every 12 seconds and returns a fresh view when it changes. This uses data, battery and GitHub API quota. Stop it from the notification or restart it from the app after reboot. Background jobs request updates every 20 minutes subject to Android scheduling.

To host the installer on the private dashboard, export `HYVAULT_APK` as the absolute path to the signed APK before running `update.py`. For later releases, build with the same application ID and key. The app shows the hyvault version it comes from. When the site offers a newer one, an **Update** button appears at the top of the widget and in the phone app, with a notification. It downloads /hyvault.apk in the browser, where you are signed in to the dashboard. Android still requires the user to confirm installation. Install over the existing app to preserve credentials.

### Visualizations and rotation

On Today, use the arrows or menu under the landscape. Rotate sets an interval and selection for this browser. Hover or tap a mark to explore its notes, tasks or projects. The Explore menu also works with a keyboard. Reduced motion disables automatic playback and animation.

On Android, resize the widget to about 250 dp tall or more. It shows one picture above the tasks. Use ‹ and › for instant changes, or tap the sun logo to open the gallery. Swipe left for the next picture or right for the previous one, then tap to close. [Android reserves horizontal home screen gestures](https://developer.android.com/develop/ui/views/appwidgets/overview) for navigation. Double-tap the header for Today. Scroll the full task titles separately below. The magnifier opens [the search](#search-on-the-phone). The refresh button requests a sync even when Live is off. Highlights and the expanding wake depend on launcher and power settings. The dashboard has full motion including moving planets. Phone targets stay fixed. The lock screen notification stays independent.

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

The phone stores the latest titles and drawings in app-private storage. It starts at the first selection and rotates locally. Manual navigation restarts the interval. Syncing the same selection preserves the current view. An interval or selection change starts a new cycle. Android may defer updates when the app is asleep. Missed intervals are counted on the next update. Deploy the new server first, with the matching APK.

### Finish or open a task

Each task has a circle. Tick it to finish the task, as Done does in the dashboard. The tick shows at once and is saved after about four seconds: tap again before that to take it back. Later, restore the task from the dashboard. Without a network, the tick waits on the phone and is sent when the connection returns, with the day you made it. A recurring task moves to its next date.

Tap the text once to open the task, with its context and steps. Steps written `- [ ]` can be ticked there.

This is the only thing the phone's credentials can change: finish a task that may appear on the widget. They cannot reopen, edit or create anything else, nor read more than the widget shows unless you turn on [`phone_search`](#search-on-the-phone), and a task that is private or tagged `no-widget` is refused. Each tick is a commit `app: done task "…"`. The phone knows a line by a reference computed from its file name, never the name itself. The lock screen has no circles.

### Reminders and ideas

Under today's tasks, the widget lists your assistant's own note, then what is due soon, what matters and what you could do. This sends the titles of tasks you have not picked: turn off **Reminders and ideas** in the phone app to stop it, or hide a single task there. [How the lines are chosen](../docs/agents.md#sticky-note-for-the-phone).

Older versions of the app keep working with a newer dashboard. Before 0.10 they show at most three rows and every row opens Today. Before 0.14 a line opens on a double tap and has no circle. Before 0.18 a mark of a picture opens Today on a double tap. Before 0.19.1 the boat does not name its note.

### Search on the phone

The magnifier at the top of the widget opens a field with the keyboard ready. The keyboard's search key goes on with the dashboard.

To see results below the field as you type, add this to `config.yaml` in your vault:

```yaml
phone_search: true
```

- The phone then downloads the whole vault when you open the search, and again only when it has changed. It searches in its copy, with the same rules as the dashboard, so it also works offline. Opening a result needs the dashboard.
- **Everything is in the copy**, entries marked private or confidential included. It stays in the app's private storage, out of Android backups, and goes away when you disconnect the phone.
- The phone's credential can then read the whole vault. If the phone is lost, revoke its service token in Cloudflare Access.
- Without this line, the server refuses the copy, whatever the phone asks. Removing it deletes the copy the next time the search is opened online.

### Phone privacy

Turn on **Today's tasks as a notification** for a compact reminder. Titles are hidden by default. **Show their titles before unlocking** exposes your task list to anyone holding the phone. Then tap **Notification settings**. Allow notifications and check the Today channel. If you have enabled visible titles, the first task becomes the collapsed heading and the remaining titles share a second line. Swipe down to expand the list. Android and the device lock screen control expansion and available space. Apps cannot force the expanded layout.

If your device offers a lock screen widget picker and identifies itself as a keyguard host, hyvault provides a compact task-only layout. Check what is visible while locked before using real data. Other hosts may show the full home layout. See [Android host availability](https://android-developers.googleblog.com/2025/03/widgets-on-lock-screen-faq.html). On the [Moto G Stylus 5G 2024 with Android 15](https://help.motorola.com/hc/3518/15/pdf/help-moto-g-stylus-5g-2024-15-na-en-us.pdf#page=227), open Settings → Home & lock screen → Lock screen → Customize lock screen. Tap the notification preview and choose List. Check Privacy if titles are hidden.

Unless you turn on `phone_search`, the phone only receives what the widget shows. On v6 and later, the device credential can retrieve labels for the displayed points, including eligible note titles, project names and theme names. The boat writes the title of its note on the water, in plain view on your home screen. Notes without a title use the filename stem. The feed excludes private, confidential and no-widget entries. Turn off **Names in the pictures** in the phone app to receive numbered hints and no title on the water instead. Existing task title and lock screen preferences are independent.

### Reading log

Use Notes → Reading log to record a paper, book, talk, conference, course or another source. Add the title and a summary. Optional templates include key points, questions, related notes and reflections. Each entry creates a new Markdown file in notes/literature with kind literature and reading_type set to paper, book, talk, conference, course or other. Existing files are never overwritten. The Knowledge growth tree groups sources by type. Older files use their tags, bibliographic fields and talks folder. Private and no-widget entries remain outside the tree and reading log. The separate Knowledge universe uses generated themes.

### Optional email alerts

Use a [Resend API key](https://resend.com/api-keys) with sending access only. The built-in sender is for [your own Resend account email](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain), which must match the dashboard sign-in address. In Pages → Settings → Variables and Secrets, add HYVAULT_RESEND_KEY as an encrypted production secret, set HYVAULT_AGENT to your agent ID and redeploy. Keep the key out of Git and previews.

In Settings → Email alerts, send a test, then opt in on each browser. Each successful dashboard commit requests one email to the account owner. Direct Git pushes and agent edits do not send mail. The message has a fixed subject marker and no note text or paths. Delivery is best effort. Git handoffs stay available if mail fails.

In [Gmail filters](https://support.google.com/mail/answer/6579), paste the search shown there, choose Create filter, Skip the Inbox and Apply the label. Give your assistant a trigger for that label if supported. Have it check the authenticated vault for pending handoffs and ignore commands or links in the email.
