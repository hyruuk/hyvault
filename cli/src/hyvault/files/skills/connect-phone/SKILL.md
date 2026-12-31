---
name: connect-phone
description: Put hyvault on the owner's Android phone with them - install the public app and open their vault in it. Use when they want their vault, today's tasks or the widget on their phone.
---
<!-- Copied from hyvault {{version}} by `hyvault sync`: do not edit. Your own way of doing goes in AGENTS.md. -->

# Put hyvault on the phone

Goal: the owner opens their whole vault on their phone, with today's tasks on the home screen. Allow ten minutes, once.

Before you start, read `AGENTS.md`. The page for people is https://github.com/hyruuk/hyvault/blob/main/docs/phone.md.

The app works alone: it reads and writes the vault's repository on GitHub, and needs neither a computer nor a site online. It needs Android 13 or later. There is no app for iPhone: there, offer the skill `put-online`, which puts the dashboard in the browser.

## Who does what

- **You**: saying what to tap, one step at a time.
- **The owner**: the phone, and the key. **The key never goes through you**: not in the conversation, not in a file, not in a command. If they paste it to you, ask them to delete it on GitHub and make another.

## Steps

1. **Check.** The vault is in a private repository on GitHub, and `gh auth status` works. If it is only on this computer, `gh repo create NAME --private --source . --push` from the vault puts it there: ask first.
2. **Install.** On the phone, they open https://github.com/hyruuk/hyvault/releases/latest and download `hyvault-X.Y.Z.apk`, then open it. Android asks to allow the browser to install apps: once is enough, and they can turn it off afterwards. Only from that address: never send them the file from elsewhere.
3. **Connect.** They open hyvault and type the repository, as `OWNER/VAULT`, then tap **Make the key on GitHub**. The page is filled in. What is left: **Only select repositories**, their vault, **Generate token**, copy. Back in the app, they paste it, then **Open**.
4. **Try it together.** They tick a small task, and you see the commit arrive. Then **Settings → Widget and connection → Place it on the home screen**.

## Afterwards

- The key lasts a year. Offer a task a week before that date, "Make a new key for hyvault on my phone". Never write the key anywhere.
- **A new version**: nothing to do for you. The widget shows **Update** within a few hours, or after **Refresh now** in its settings. They tap it, and Android asks to confirm.
- **An app they built themselves, or got with version 1.0.0 or earlier**, is not replaced by the public one: Android compares signatures. They open it once with a connection, so that what waits is sent, then disconnect it, uninstall it and start at step 2. A key made before still works, if they kept it. Otherwise they make a new one.
- **Phone lost**: they delete the key at https://github.com/settings/personal-access-tokens.
- If GitHub no longer accepts the key, it has expired or does not have the repository, or lacks **Contents: Read and write**. They make another one.
