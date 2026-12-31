# Checking and maintaining hyvault

[Local setup](../README.md) · [User guide](guide.md) · [Private hosting](../app/MOBILE.md)

## Configuration

| Setting | Where it belongs | Purpose |
| --- | --- | --- |
| `VAULT_REPO` | Local shell | Private data repository in owner/name form. Production uses the repository supplied to the publisher. |
| `VAULT_REF` | Local shell or Pages configuration | Existing data branch, default main. Keep every writer on the intended branch. |
| `PORT` | Local shell | Dashboard port, default 8788. |
| `VITE_AGENT_ID`, `VITE_OWNER_ID` | Before building | Browser role names. Defaults are agent and owner. |
| `HYVAULT_AGENT`, `HYVAULT_TIMEZONE` | Shell or production variables | Enable daily handoffs and set their local date. Use the same zone as config.yaml. |
| `GITHUB_TOKEN`, `VAULT_ACCESS` | Production secrets | Repository credential and Access configuration. The publisher sets these. |
| `HYVAULT_APK` | Publisher's shell | Absolute path to a signed APK to host privately. |
| `WIDGET_VERSION` | Production variable | Integer Android versionCode offered for download. |
| `HYVAULT_RESEND_KEY` | Optional production secret | Owner-only email alerts after opting in. |

Run the local server only on loopback. Keep LOCAL_DEV out of production. The authenticated dashboard receives the entire private archive. Anyone with repository access can read earlier Git revisions. Hiding an item on the phone does not remove it from the repository.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Empty first run | An initialized repository starts empty. Create a capture and refresh. Check the data branch if it disappears. |
| No data or sign-in loop | Check GitHub CLI access locally. On Pages, check the exact Access hostname, audience, allowed email, repository and production secrets. |
| Save conflict | Copy your draft first. Cancel to see the latest file, merge the changes and save. Saving again after the conflict warning can replace someone else's edit. |
| No projects or themes | Add a project file or supply the generated knowledge files described in the [data guide](agents.md). |
| Widget has no tasks | Pick tasks for Today. Check hidden choices, private tags, phone hostname, service token expiration and the separate widget audience. Tap refresh. |
| Sticky note is missing or incomplete | Check that it is on in Today → Widget and compare the preview. For the assistant's lines, check the filename, `date`, `kind: sticky` and the linked files. |
| Lock screen looks empty | Check Android notification permission, channel settings and the display style. Some phones display an icon until you expand the notification. |
| No agent reply | Confirm the message recipient, branch and agent schedule. A handoff or email needs a running consumer. |
| Upgrade rejected | Compare the package name and signing key with the installed build. Uninstalling clears the saved token. |

## Checks and recovery

From the repository root, run these checks without a production deployment.

```sh
python3 tools/test_tools.py
(cd app && npm ci && npm run check && python3 scripts/test_publish.py)
```

Before a public release, inspect tracked files, Git history and screenshot contents. Keep private data, local environment files, signing keys and personal builds out of the fork. Test Android on a device with private titles disabled first. Verify both compact and expanded notifications.

For a deleted file, inspect the history in a separate private clone. Restore just that path from the desired commit, review the diff and commit the recovery. If a credential was exposed, revoke it at its provider, replace it in production secrets and redeploy. Removing a committed credential from the latest file leaves historical copies.

## Android checks

From the repository root with JDK 17, test the timer and both notification layouts without an emulator.

```sh
cd android
out=$(mktemp -d)
javac -d "$out" src/main/java/org/hyvault/today/{Cycle,TaskLines}.java checks/*.java
java -ea -cp "$out" org.hyvault.today.CycleCheck
java -ea -cp "$out" org.hyvault.today.TaskLinesCheck
```

On a phone, set two pictures and a one-minute interval. Confirm only one is visible, the arrows wrap around, and a swipe inside the sun gallery changes the home widget. Refresh halfway through a cycle to check that sync keeps the active picture. Turn off rotation and confirm manual navigation still works. If the launcher retains an old layout, remove and re-add the widget without uninstalling the app.
