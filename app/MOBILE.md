# The dashboard online

This is optional. The [app on your phone](../docs/phone.md) and the dashboard [on your computer](../README.md#run-locally) work without it. Put the dashboard online if you want it in any browser: at work, on an iPhone or on a tablet.

**The easy way is to do it with your assistant.** On your computer, tell it "Put my dashboard online with me". It follows [this skill](../cli/src/hyvault/files/skills/put-online/SKILL.md): it runs the commands and tells you what to click. You type the secrets yourself, and it never sees them. The same steps by hand are below.

## Host the dashboard

It uses [Cloudflare Pages](https://pages.cloudflare.com) and its sign-in, Access, both free for this use. Cloudflare asks for payment details when you open Zero Trust, even for the free plan. Use your own accounts.

1. Check out the version you want, run `npm ci` in `app`, then `./node_modules/.bin/wrangler login`.
2. Describe your site in `.hyvault/install.json`, in your private data repository. [An example](../docs/operations.md#versions-and-updates). Add `"email"`, the only address that may sign in. `team` is found for you.
3. `python3 scripts/online.py create FILE` makes the project, with an empty page.
4. In Zero Trust → Integrations → Identity providers, add One-time PIN.
5. In Workers & Pages → your project → Settings, choose **Enable access policy**. It protects the address of each version only. Manage it, open the application of the project, delete the `*` in the subdomain of its public hostname and save: it now protects the main address. Then enable the policy again for the versions. [Cloudflare's own steps](https://developers.cloudflare.com/pages/platform/known-issues/#enable-access-on-your-pagesdev-domain). In both applications keep a single policy, Allow, with your exact email.
6. Only if the phone app should go through this dashboard instead of GitHub, create a [service token](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/) for the phone in Zero Trust → Access controls → Service credentials. The server accepts one phone credential. Keep the secret in a password manager. Create a separate self-hosted application for the main address with the path `widget`, and a single **Service Auth** policy with that token. Add the client ID to the file as `"widget_client"`. Never allow the service token on the dashboard itself.
7. `python3 scripts/online.py check FILE` says what is still open, then fills in the identifiers of the applications.
8. Create a [fine-grained GitHub token](https://github.com/settings/personal-access-tokens/new) with Contents read and write on your private data repository only. Run `python3 scripts/online.py secrets FILE` and paste it: it stays hidden, and goes to Cloudflare only.
9. Publish with [`update.py`](../docs/operations.md#versions-and-updates), as for any later version.
10. In a private browser window, expect a sign-in on the site and on /api/snapshot. Sign in and try a change you can undo. The API answers on the main address only, so the address of a version cannot read your data. To disconnect the installation, revoke the GitHub token and the service token.

Never set LOCAL_DEV in production.

To offer the phone app on the dashboard, export `HYVAULT_APK` as the absolute path of the `.apk` before you run `update.py`. Phones connected to the dashboard then see an **Update** button.

## Optional email alerts

Use a [Resend API key](https://resend.com/api-keys) with sending access only. The built-in sender is for [your own Resend account email](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain), which must match the dashboard sign-in address. In Pages → Settings → Variables and Secrets, add HYVAULT_RESEND_KEY as an encrypted production secret, set HYVAULT_AGENT to your agent ID and redeploy. Keep the key out of Git and previews.

In Settings → Email alerts, send a test, then opt in on each browser. Each successful dashboard commit requests one email to the account owner. Direct Git pushes and agent edits do not send mail. The message has a fixed subject marker and no note text or paths. Delivery is best effort. Git handoffs stay available if mail fails.

In [Gmail filters](https://support.google.com/mail/answer/6579), paste the search shown there, choose Create filter, Skip the Inbox and Apply the label. Give your assistant a trigger for that label if supported. Have it check the authenticated vault for pending handoffs and ignore commands or links in the email.
