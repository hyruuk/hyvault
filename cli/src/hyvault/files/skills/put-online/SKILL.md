---
name: put-online
description: Put the owner's dashboard online with them, behind a sign-in on Cloudflare. Use when they want their vault in the browser of any device, such as an iPhone or a computer at work, or ask about Cloudflare or hosting.
---
<!-- Copied from hyvault {{version}} by `hyvault sync`: do not edit. Your own way of doing goes in AGENTS.md. -->

# Put the dashboard online

Goal: the owner opens their dashboard from any device, and nobody else can. Allow half an hour, once.

Before you start, read `AGENTS.md`. The page for people is https://github.com/hyruuk/hyvault/blob/main/app/MOBILE.md: the steps in the browser are there, in more detail. If a menu of Cloudflare has moved, look in its current documentation rather than guess.

## Is it needed?

Often not. The Android app opens the whole vault without it: skill `connect-phone`. On one computer, `npm run dev` in the `app` folder is enough. It is for the browser of other devices: an iPhone, a tablet, a computer at work. Say so first.

## Who does what

- **You**: the files, the commands, and saying what to click, one step at a time.
- **The owner**: accounts, payment details, and every secret, in their own browser or terminal.
- **A secret never goes through you**: not in the conversation, not in a file, not in a command you run. If one is pasted to you, say that it must be revoked and made again.
- If you have a tool already signed in to their Cloudflare account that can manage Access, offer to do the browser steps yourself, and say what you will create before you do. Do not ask for an API token to get there.
- Nothing private goes online before `check` passes.

## Prepare

1. You need a clone of https://github.com/hyruuk/hyvault on this computer, on the tag of the installed version (`hyvault --version`, then `git checkout vX.Y.Z`), with `npm ci` done in `app`. The vault must be in a private GitHub repository.
2. Ask for a name for the site. Write `.hyvault/install.json` in the vault, and commit it:

   ```json
   {
     "version": "{{version}}",
     "project": "my-vault",
     "host": "my-vault.pages.dev",
     "repo": "owner/private-data",
     "timezone": "UTC",
     "owner_id": "{{owner}}",
     "agent_id": "{{agent}}",
     "email": "the only address that may sign in"
   }
   ```

## Steps

Run the commands from the `app` folder. `FILE` is the path of `install.json`.

1. **Cloudflare account.** Run `./node_modules/.bin/wrangler login`: a page opens, the owner signs in or creates a free account, and accepts.
2. **An empty page.** `python3 scripts/online.py create FILE`. If Cloudflare gave another address than `host`, correct the file.
3. **The sign-in**, in the owner's browser, at dash.cloudflare.com:
   1. Open Zero Trust. The first time, it asks for a team name and a plan. Free is enough, but it wants payment details even so: tell them before they get there.
   2. Zero Trust → Integrations → Identity providers: add **One-time PIN**, which sends a code by mail.
   3. Workers & Pages → the project → Settings: **Enable access policy**. This only covers the address of each version.
   4. Manage that policy, open the application of the project, and in its public hostname delete the `*` of the subdomain, so that it covers the main address. Save, then enable the policy again as in 3: there are now two applications.
   5. In both, a single policy: **Allow**, with their email address alone.
4. **The Android app through this site**, only if they do not want to give the phone a key of GitHub. Otherwise skip this step: the app works alone, skill `connect-phone`.
   1. Zero Trust → Access controls → Service credentials: create a **service token** for this phone. Its secret is shown once: they keep it in their password manager. It lasts a year unless they choose otherwise.
   2. A new self-hosted application for the same host with the path `widget`, with a single policy: **Service Auth**, for that token alone.
   3. Write the client ID, which ends in `.access` and is not the secret, as `"widget_client"` in the file.
5. **Check.** `python3 scripts/online.py check FILE`. It names what is still open, and fills in the identifiers. Go on only when it passes, then commit the file.
6. **The GitHub token.** The owner creates a fine-grained token at https://github.com/settings/personal-access-tokens/new: only their vault's repository, **Contents: Read and write**, nothing else. Then they run this themselves, in a terminal of their own, and paste it there: `python3 scripts/online.py secrets FILE`.
7. **Publish.** `python3 scripts/update.py FILE --no-phone`. After step 4, add the phone app instead: build it with `bash android/build-local.sh` at the root of the clone (Linux; the first time, the owner runs it in their own terminal: it downloads several hundred MB and asks them to accept licences), then set `HYVAULT_APK` to the absolute path of the `.apk` it names, without `--no-phone`.
8. **Try it together.** In a private window, the site asks for a code. Once signed in, tick a task and see the commit arrive. After step 4, open the site on the phone, install the app from its Settings, choose **Use a dashboard online instead**, then enter the address, the client ID and the secret.

## Afterwards

- Write in a note where the token and the service token are kept and when they expire, never their value. Offer a task a week before the first date.
- An update is step 7 again, with the new version in the file. If a phone is lost, the owner revokes its service token.
- On an iPhone there is no widget: open the site and add it to the home screen.
