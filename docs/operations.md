# Checking and maintaining hyvault

[Local setup](../README.md) · [User guide](guide.md) · [On your phone](phone.md) · [Online](../app/MOBILE.md)

## Configuration

| Setting | Where it belongs | Purpose |
| --- | --- | --- |
| `VAULT_REPO` | Local shell | Private data repository in owner/name form. Production uses the one of the installation file. |
| `VAULT_REF` | Local shell or Pages configuration | Existing data branch, default main. Keep every writer on the intended branch. |
| `PORT` | Local shell | Dashboard port, default 8788. |
| `VITE_AGENT_ID`, `VITE_OWNER_ID` | Before building | Browser role names. Defaults are agent and owner. |
| `VITE_AGENT_NAME`, `VITE_CODE_NAME` | Before building | Names shown on screen. Defaults are Assistant and Coding agent. |
| `HYVAULT_AGENT`, `HYVAULT_TIMEZONE` | Shell or production variables | Enable daily handoffs and set their local date. Use the same zone as config.yaml. |
| `GITHUB_TOKEN`, `VAULT_ACCESS` | Production secrets | Repository credential and Access configuration. `online.py secrets` sets these. |
| `HYVAULT_APP_ID` | Shell, before `build-local.sh` | Android package name, default org.hyvault.today. For an app of your own: a new name installs a second app. |
| `HYVAULT_RELEASES` | Shell, before `build-local.sh` or `release.sh` | Public repository whose releases update the app, default none, or hyruuk/hyvault in `release.sh`. |
| `HYVAULT_KEYSTORE`, `HYVAULT_KEYSTORE_PASSWORD_FILE` | Maintainer's shell, before `release.sh` | [The key of the public app](#publish-the-phone-app), default `release.p12` and `release.password` in `~/.config/hyvault`. |
| `HYVAULT_RESEND_KEY` | Optional production secret | Owner-only email alerts after opting in. |

Run the local server only on loopback. Keep LOCAL_DEV out of production. The authenticated dashboard receives the entire private archive. Anyone with repository access can read earlier Git revisions. Hiding an item on the phone does not remove it from the repository.

## Versions and updates

The software and your data live in two repositories. This one holds the tool, with no personal data. Your private data repository holds your files and one installation file that says which version you run. Develop changes here, tag a version, then update your installation to that tag.

Versions follow `MAJOR.MINOR.PATCH` and are listed in the [changelog](../CHANGELOG.md).

- **Major**: something you must do by hand, such as changing a setting or a command. The changelog says what. Your files are always [converted for you](#format-of-the-files).
- **Minor**: new features.
- **Patch**: fixes and small adjustments.
- **Phone app**: it carries the version in which it last changed, set as `appVersion` in `android/build.gradle`. A release that changes only the site leaves it alone, and phones are told only when there is something to install. Every release carries the app all the same. Android's own number is computed from it.

The same pages are built in three ways. `npm run build` is the dashboard, with its server in `functions/`. `npm run app` puts the pages and that server inside the phone app, in `android/pages`: the app only has to keep the key and pass requests on to GitHub, as described in `app/src/alone/shell.ts`. The public demo is the same dashboard with an invented vault and its server inside the page: `npm run demo` in `app` builds it in `app/dist-site/demo`. Its content is in `app/demo/vault.txt`, with dates counted from today. The same command makes [the website of the documentation](https://hyruuk.github.io/hyvault/) around it, from the Markdown files, with `app/scripts/docs.mjs`. A push to `main` publishes both on GitHub Pages.

To release, set the same version in `app/package.json`, `app/package-lock.json`, `cli/pyproject.toml` and `cli/uv.lock`, set `appVersion` in `android/build.gradle` if the phone app changed, add a changelog entry, commit, then tag `vX.Y.Z`. Then [attach the phone app](#publish-the-phone-app).

### Publish the phone app

Phones look at the latest release on GitHub, for a file named `hyvault-X.Y.Z.apk`. From the tag, once its release page exists:

```sh
bash android/release.sh --upload vX.Y.Z
```

Without `--upload` it only builds and checks. It signs with the release key, which never goes into a repository: `release.p12` and `release.password`, in `~/.config/hyvault`. `android/release-key.sha256` holds the fingerprint of its certificate, and the script refuses any other key.

- **Every release needs the file**, even when the app did not change: phones only look at the latest one.
- **Back up the key** in two places apart from this computer. If it is lost, everyone has to uninstall the app to get the next version. Whoever has it can sign an update for everyone's phone.
- `bash android/release.sh --new-key` makes it, once in the life of the project. It refuses when there is one.

### Update your installation

To update your installation, from your clone of hyvault:

```sh
git pull
uv tool install ./cli      # or "./cli[knowledge]", as you installed it
hyvault sync               # the rules and skills kept in your vault
(cd app && npm ci)
```

The [phone app](phone.md#updates) updates by itself.

To update an installation that is [already online](../app/MOBILE.md#host-the-dashboard), describe it once in your private data repository, for example in `.hyvault/install.json`:

```json
{
  "version": "1.1.0",
  "project": "my-vault",
  "host": "my-vault.pages.dev",
  "team": "my-team",
  "repo": "owner/private-data",
  "timezone": "UTC",
  "owner_id": "owner",
  "agent_id": "agent",
  "agent_name": "Assistant"
}
```

`online.py check` adds the identifiers of the sign-in. Then check out the tag and publish it. Never put credentials in this file. Your Cloudflare secrets are kept.

```sh
git fetch --tags && git checkout v1.1.0
cd app
python3 scripts/update.py ../../my-private-data/.hyvault/install.json
```

Then update the command line and the rules and skills kept in your vault. `hyvault sync` commits them.

```sh
uv tool install "hyvault[knowledge] @ git+https://github.com/hyruuk/hyvault@v1.1.0#subdirectory=cli"
hyvault sync
```

Add `--dry-run` to `update.py` to check and build only. To go back, set the previous version and publish its tag.

### Format of the files

The format has its own number, now **1**, kept in `.hyvault/format` of your vault.

- Within a number, a file that is valid stays valid. Optional fields and new values may be added. None is removed or given another meaning.
- hyvault keeps the fields it does not know.
- If the number ever changes, `hyvault sync` converts your files in one commit, which you can undo. Until then the command line stops rather than mix two formats.
- Publish the dashboard first, then run `hyvault sync`: a dashboard also reads the format just before its own.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Empty first run | An initialized repository starts empty. Create a capture and refresh. Check the data branch if it disappears. |
| No data or sign-in loop | Check GitHub CLI access locally. On Pages, check the exact Access hostname, audience, allowed email, repository and production secrets. |
| The same passage twice in a note | It was rewritten in two places at once, so both versions were kept. Delete the one you do not want. Git history has each of them. |
| “Not sent yet” stays in the app | Open a page with a connection. If a message says why GitHub refuses a change, follow it: the change stays on the phone until it leaves. |
| No projects or themes | Add a project file or build the knowledge files with [the command line](cli.md#related-notes-themes-and-papers). |
| Widget has no tasks | Pick tasks for Today. Check the tasks hidden in the phone app and private tags, then tap refresh. |
| Sticky note is missing or incomplete | Check **Reminders and ideas** in the phone app. For the assistant's lines, check the filename, `date`, `kind: sticky` and the linked files. |
| Lock screen looks empty | Check Android notification permission, channel settings and the display style. Some phones display an icon until you expand the notification. |
| No agent reply | Confirm the message recipient, branch and agent schedule. A handoff or email needs a running consumer. |
| The app says GitHub refused the key | It expired, does not have this repository, or lacks Contents: Read and write. [Make another](phone.md#the-key). |
| The app refuses an update | It was not signed with the key of the installed app. [Install the public one](phone.md#updates) once. Uninstalling clears the saved key. |

## Checks and recovery

From the repository root, run these checks without a production deployment.

```sh
python3 tools/test_tools.py
(cd cli && uv run pytest -q)
(cd app && npm ci && npm run check && python3 scripts/test_publish.py && python3 scripts/test_update.py)
```

Before a public release, inspect tracked files, Git history and screenshot contents. Keep private data, local environment files, signing keys and personal builds out of the repository. Test Android on a device with private titles disabled first. Verify both compact and expanded notifications.

For a deleted file, inspect the history in a separate private clone. Restore just that path from the desired commit, review the diff and commit the recovery. If a credential was exposed, revoke it at its provider, replace it in production secrets and redeploy. Removing a committed credential from the latest file leaves historical copies.

## Android checks

From the repository root with JDK 17, test the timer, both notification layouts, the search and the access to GitHub without an emulator.

```sh
cd android
out=$(mktemp -d)
javac -d "$out" src/main/java/org/hyvault/today/{Cycle,TaskLines,Finder,GitHub}.java checks/*.java
java -ea -cp "$out" org.hyvault.today.CycleCheck
java -ea -cp "$out" org.hyvault.today.TaskLinesCheck
java -ea -cp "$out" org.hyvault.today.FinderCheck
java -ea -cp "$out" org.hyvault.today.GitHubCheck
```

On a phone, keep two pictures and set them to change every 20 minutes. Confirm only one is visible, the arrows wrap around, and a swipe inside the sun gallery changes the home widget. Refresh halfway through a cycle to check that sync keeps the active picture. Turn off rotation and confirm manual navigation still works. If the launcher retains an old layout, remove and re-add the widget without uninstalling the app.
