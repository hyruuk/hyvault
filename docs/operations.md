# Updates and help

## Update your installation

The Android app offers its updates itself. The app on your computer says when there is one: download it and open it, as the first time. For the rest, from the folder where you cloned hyvault:

```sh
cd hyvault
git pull
uv tool install ./cli      # or "./cli[knowledge]", as you installed it
hyvault sync               # the rules and skills kept in your vault
(cd app && npm ci)
```

[Update the dashboard online](../app/MOBILE.md#update-it). The [changelog](../CHANGELOG.md) says what is new.

## When something is wrong

| What you see | What to do |
| --- | --- |
| The app says GitHub refused the key | It expired, or does not open this vault. [Make another](start.md#3-the-app-on-android). |
| “Not sent yet” stays | Open the app with a connection. If it gives a reason, follow it. Nothing is lost meanwhile. |
| The same passage twice in a note | It was rewritten in two places. Delete the one you do not want. |
| The widget has no tasks | Pick tasks for today, and look at the tasks hidden in its settings. |
| Nothing on the lock screen | Allow notifications for hyvault in the settings of Android. |
| No themes, no graph | They come from [related notes](cli.md#related-notes-themes-and-papers). |
| Your assistant does not answer | It only works when you start it, or [on a schedule](agents.md#a-rhythm). |
| The app refuses an update | It comes from another source. [Install the public one](phone.md#updates). |

Every version of every file stays in the history of your repository on GitHub, deleted ones too.

If a password or a key ends up in your vault, change it where it comes from. Removing it from the file is not enough: the history keeps it.

[Report a problem](https://github.com/hyruuk/hyvault/issues), without copying anything from your vault.
