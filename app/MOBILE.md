# The dashboard online

This is optional. The [app on your phone](../docs/phone.md) and the dashboard [on your computer](../README.md#run-locally) work without it, and it works without them. Put the dashboard online if you want it in any browser: at work, on an iPhone or on a tablet.

**The easy way is to do it with your assistant.** On your computer, tell it "Put my dashboard online with me". It follows [this skill](../cli/src/hyvault/files/skills/put-online/SKILL.md): it runs the commands and tells you what to click. You type the secrets yourself, and it never sees them. The same steps by hand are below.

## Host the dashboard

It uses [Cloudflare Pages](https://pages.cloudflare.com) and its sign-in, Access, both free for this use. Cloudflare asks for payment details when you open Zero Trust, even for the free plan. Use your own accounts.

1. Check out the version you want, run `npm ci` in `app`, then `./node_modules/.bin/wrangler login`.
2. Describe your site in `.hyvault/install.json`, in your private data repository. [An example](../docs/operations.md#versions-and-updates). Add `"email"`, the only address that may sign in. `team` is found for you.
3. `python3 scripts/online.py create FILE` makes the project, with an empty page.
4. In Zero Trust → Integrations → Identity providers, add One-time PIN.
5. In Workers & Pages → your project → Settings, choose **Enable access policy**. It protects the address of each version only. Manage it, open the application of the project, delete the `*` in the subdomain of its public hostname and save: it now protects the main address. Then enable the policy again for the versions. [Cloudflare's own steps](https://developers.cloudflare.com/pages/platform/known-issues/#enable-access-on-your-pagesdev-domain). In both applications keep a single policy, Allow, with your exact email.
6. `python3 scripts/online.py check FILE` says what is still open, then fills in the identifiers of the applications.
7. Create a [fine-grained GitHub token](https://github.com/settings/personal-access-tokens/new) with Contents read and write on your private data repository only. Run `python3 scripts/online.py secrets FILE` and paste it: it stays hidden, and goes to Cloudflare only.
8. Publish with [`update.py`](../docs/operations.md#versions-and-updates), as for any later version.
9. In a private browser window, expect a sign-in on the site and on /api/snapshot. Sign in and try a change you can undo. The API answers on the main address only, so the address of a version cannot read your data. To disconnect the installation, revoke the GitHub token.

Never set LOCAL_DEV in production.

## If your phone went through the dashboard

Until 1.0.0 the phone app could be connected to the dashboard, with a service token. It now [connects to GitHub by itself](../docs/phone.md#install-it), and the dashboard has nothing left for it. What was made on Cloudflare for it stays until you remove it, and opens nothing of your vault. Once your phone is connected to GitHub, you can clean up, in Zero Trust:

1. **Access controls → Applications**: delete the application whose path is `widget`. Leave the two others, they are your sign-in.
2. **Access controls → Service credentials**: delete the token of the phone.
3. In `.hyvault/install.json`, remove `widget_client` and `widget_aud`.

## Optional email alerts

Use a [Resend API key](https://resend.com/api-keys) with sending access only. The built-in sender is for [your own Resend account email](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain), which must match the dashboard sign-in address. In Pages → Settings → Variables and Secrets, add HYVAULT_RESEND_KEY as an encrypted production secret, set HYVAULT_AGENT to your agent ID and redeploy. Keep the key out of Git and previews.

In Settings → Email alerts, send a test, then opt in on each browser. Each successful dashboard commit requests one email to the account owner. Direct Git pushes and agent edits do not send mail. The message has a fixed subject marker and no note text or paths. Delivery is best effort. Git handoffs stay available if mail fails.

In [Gmail filters](https://support.google.com/mail/answer/6579), paste the search shown there, choose Create filter, Skip the Inbox and Apply the label. Give your assistant a trigger for that label if supported. Have it check the authenticated vault for pending handoffs and ignore commands or links in the email.
