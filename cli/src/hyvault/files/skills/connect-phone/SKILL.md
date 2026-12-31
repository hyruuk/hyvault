---
name: connect-phone
description: Put hyvault on the owner's Android phone with them - build the app, hand it over through their private repository, and open their vault in it. Use when they want their vault, today's tasks or the widget on their phone, or a newer version of the app.
---
<!-- Copied from hyvault {{version}} by `hyvault sync`: do not edit. Your own way of doing goes in AGENTS.md. -->

# Put hyvault on the phone

Goal: the owner opens their whole vault on their phone, with today's tasks on the home screen. Allow a quarter of an hour, once.

Before you start, read `AGENTS.md`. The page for people is https://github.com/hyruuk/hyvault/blob/main/docs/phone.md.

The app works alone: it reads and writes the vault's repository on GitHub, and needs no site online. It needs Android 13 or later. There is no app for iPhone: there, offer the skill `put-online`, which puts the dashboard in the browser.

## Who does what

- **You**: the files, the commands, and saying what to tap, one step at a time.
- **The owner**: the phone, and the key. **The key never goes through you**: not in the conversation, not in a file, not in a command. If they paste it to you, ask them to delete it on GitHub and make another.

## Steps

1. **Check.** The vault is in a private repository on GitHub, and `gh auth status` works. If it is only on this computer, `gh repo create NAME --private --source . --push` from the vault puts it there: ask first.
2. **Get the tool.** You need a clone of https://github.com/hyruuk/hyvault on this computer, on the tag of the installed version: `hyvault --version`, then `git checkout vX.Y.Z`. And Node.js.
3. **Build and hand over**, on Linux, from the root of the clone:

   ```sh
   bash android/build-local.sh --publish OWNER/VAULT
   ```

   The first time, it downloads several hundred megabytes and the licences of the Android tools wait for a typed answer: say so, and ask the owner to run the command in their own terminal. Later you can run it yourself. It puts the app in a release of their private repository, and prints its address. On another system, build with Android Studio, then `gh release create hyvault-app hyvault-X.Y.Z.apk -R OWNER/VAULT`, with the version in the name of the file. For a later version: `gh release upload` instead of `create`. The address is `https://github.com/OWNER/VAULT/releases/tag/hyvault-app`.
4. **Install.** On the phone, they open that address, signed in to GitHub, and download the `.apk`. Android asks to allow the browser to install apps: once is enough, and they can turn it off afterwards.
5. **Connect.** They open hyvault and type the repository, as `OWNER/VAULT`, then tap **Make the key on GitHub**. The page is filled in. What is left: **Only select repositories**, their vault, **Generate token**, copy. Back in the app, they paste it, then **Open**.
6. **Try it together.** They tick a small task, and you see the commit arrive. Then **Settings → Widget and connection → Place it on the home screen**.

## Afterwards

- The key lasts a year. Offer a task a week before that date, "Make a new key for hyvault on my phone". Never write the key anywhere.
- **A new version**: steps 2 and 3 again, after `git fetch --tags`, on the same computer. The widget shows **Update** by itself, within a few hours or after **Refresh now** in its settings. Android refuses an app built on another computer: suggest a backup of `~/.android/debug.keystore`, outside the vault.
- **Phone lost**: they delete the key at https://github.com/settings/personal-access-tokens.
- If GitHub no longer accepts the key, it has expired or does not have the repository, or lacks **Contents: Read and write**. They make another one.
