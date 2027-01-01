# Online

The same pages at an address of your own, behind your sign-in: for an iPhone, a tablet, or a computer where you cannot install anything. On your computer, say to your assistant:

> Put my dashboard online with me.

It runs the commands and tells you what to click. You type the secrets yourself, and it never sees them.

It uses [Cloudflare Pages](https://pages.cloudflare.com) and its sign-in, free for this use. Cloudflare asks for payment details all the same.

## Update it

Say "Update my dashboard" to your assistant. Or, from the folder where you cloned hyvault, with the version you want:

```sh
git fetch --tags && git checkout v1.5.0
cd app
python3 scripts/update.py ../../my-vault/.hyvault/install.json
```

## By hand

1. Check out the version you want, run `npm ci` in `app`, then `./node_modules/.bin/wrangler login`.
2. Describe your site in `.hyvault/install.json`, in your private data repository. [An example](#the-file). Add `"email"`, the only address that may sign in. `team` is found for you.
3. `python3 scripts/online.py create FILE` makes the project, with an empty page.
4. In Zero Trust → Integrations → Identity providers, add One-time PIN.
5. In Workers & Pages → your project → Settings, choose **Enable access policy**. It protects the address of each version only. Manage it, open the application of the project, delete the `*` in the subdomain of its public hostname and save: it now protects the main address. Then enable the policy again for the versions. [Cloudflare's own steps](https://developers.cloudflare.com/pages/platform/known-issues/#enable-access-on-your-pagesdev-domain). In both applications keep a single policy, Allow, with your exact email.
6. `python3 scripts/online.py check FILE` says what is still open, then fills in the identifiers of the applications.
7. Create a [fine-grained GitHub token](https://github.com/settings/personal-access-tokens/new) with Contents read and write on your private data repository only. Run `python3 scripts/online.py secrets FILE` and paste it: it stays hidden, and goes to Cloudflare only.
8. Publish with [`update.py`](#update-it), as for any later version.
9. In a private browser window, expect a sign-in on the site and on /api/snapshot. Sign in and try a change you can undo. The API answers on the main address only, so the address of a version cannot read your data. To disconnect the installation, revoke the GitHub token.

### The file

`.hyvault/install.json`, in your vault, describes your site. Never put a password or a key in it.

```json
{
  "version": "1.5.0",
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

## Email alerts

Use a [Resend API key](https://resend.com/api-keys) with sending access only. The built-in sender is for [your own Resend account email](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain), which must match the dashboard sign-in address. In Pages → Settings → Variables and Secrets, add HYVAULT_RESEND_KEY as an encrypted production secret, set HYVAULT_AGENT to your agent ID and redeploy. Keep the key out of Git and previews.

In Settings → Email alerts, send a test, then opt in on each browser. Each successful dashboard commit requests one email to the account owner. Direct Git pushes and agent edits do not send mail. The message has a fixed subject marker and no note text or paths. Delivery is best effort. Git handoffs stay available if mail fails.

In [Gmail filters](https://support.google.com/mail/answer/6579), paste the search shown there, choose Create filter, Skip the Inbox and Apply the label. Give your assistant a trigger for that label if supported. Have it check the authenticated vault for pending handoffs and ignore commands or links in the email.

## If your phone was connected before version 1.1.0

The phone app went through the dashboard. It now [connects to GitHub by itself](../docs/start.md#3-the-app-on-android). Once that is done, clean up in Cloudflare Zero Trust:

1. **Access controls → Applications**: delete the application whose path is `widget`. Leave the two others, they are your sign-in.
2. **Access controls → Service credentials**: delete the token of the phone.
3. In `.hyvault/install.json`, remove `widget_client` and `widget_aud`.
