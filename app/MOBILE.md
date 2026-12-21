# Private hosting and Android

First verify the [local dashboard](../README.md) with a private test repository. Use your own accounts. Read the [Pages Access instructions](https://developers.cloudflare.com/pages/platform/known-issues/) before publishing.

## Host the dashboard

1. Set up Cloudflare Zero Trust and add One-time PIN under Integrations → Identity providers. Retain the team slug, the part before `.cloudflareaccess.com`.
2. In `app/wrangler.toml`, choose a unique Pages project name. Under `[vars]` optionally add `HYVAULT_AGENT = "agent"` and `HYVAULT_TIMEZONE = "UTC"`. Keep these aligned with [your roles](../docs/agents.md). Never set LOCAL_DEV in production.
3. Run `npm ci`, `./node_modules/.bin/wrangler login` and `python3 scripts/publish.py` from the app directory. Enter the project name and NEW. The initial upload contains a placeholder. Pause at the hostname prompt to configure Access.
4. In Pages → Settings → General enable an Access policy. Protect **both** the production hostname and its wildcard preview hostname. The initial Pages option may only cover the wildcard. In Access controls → Applications edit the generated application and include the production domain. Allow only your exact email through One-time PIN. Remove broader rules. Collect the production application's audience tag (AUD).
5. For Android, create a separate [service token](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/) per phone in Zero Trust → Access controls → Service credentials. The current server configuration supports one device credential. Keep the ID and secret in a password manager. Create a separate self-hosted application for the production hostname at path `/widget`. Attach only a **Service Auth** policy including that specific token. Record the distinct widget AUD. Never authorize the service token for the dashboard or /api.
6. Resume the script. Supply the actual production hostname, team slug, email, AUDs, phone client ID and private repository name. A blank widget AUD disables phone access. The script checks anonymous access and the target deployment before asking for a GitHub fine-grained token. Give that token Contents read and write only on your private data repo. Enter it in the hidden prompt. Keep both production secrets out of previews.
7. Test a private browser window. Expect a login prompt on production, preview and /api/snapshot. An unauthenticated /widget must return no titles. Sign in to production and check a reversible edit. Preview deployments cannot read your data because the API checks the production hostname. Revoke the GitHub token and phone token to disconnect the installation.

## Build and update the phone app

Run `bash android/build-local.sh` from the repository root on Linux x86_64. This downloads a JDK, Gradle and Android tools into your local cache. Review the SDK licenses when prompted. Alternatively open android in Android Studio with JDK 17, Gradle 8.9 and Android SDK 35. The script produces a debug APK for personal testing. Keep your signing key private and backed up. For a distributed release, configure your own release signing before the first install.

Install the APK on your device. Enter only the dashboard hostname, then the service token ID and secret. Save and refresh. Long-press the home screen and add **hyvault Today** from Widgets. Pick up to three tasks in Today → Widget, configure their order, color theme, spacing and header, and save. Hidden task slugs are stored in `.hyvault/widget.json` in the private repository and omitted from the phone response.

The optional lock-screen notification has separate controls for showing titles. Anyone holding the phone may read them when enabled. Live sync opens a foreground service while running. The server checks for a new Git revision approximately every 12 seconds and returns a fresh view when it changes. This uses data, battery and GitHub API quota. Stop it from the notification or restart it from the app after reboot. Background jobs request updates every 20 minutes subject to Android scheduling.

To host the installer on the private dashboard, export `HYVAULT_APK` as the absolute path to the signed APK before running the publish script. Set `WIDGET_VERSION` in the Wrangler vars to match the integer versionCode. For future releases increase versionCode, build with the same application ID and key, and update the file and variable together. The phone offers a download from /hyvault.apk. Android still requires the user to confirm installation. Install over the existing app to preserve credentials.
### Visualizations and rotation (Android v4)

On Today, choose a view using the arrows or menu under the landscape. Rotate lets you select a set and interval per browser. The default is the interactive Zen horizon. Automatic rotation pauses while you explore the art or a progress detail and respects reduced motion.

Under Widget, choose a fixed view or enable Rotate home screen views. Pick at least two views and save. Rotation uses shared clock intervals of 20 minutes, 1, 3, 6 or 24 hours. Changes appear on the next sync and may be delayed by Android. The arrow in the upper right requests a fresh sync without waiting for Live. The lock screen notification stays independent. See [sample illustrations](public/gallery.png).

Zen garden and Project orbits follow active projects. Activity heatmap shows the most recent completion per task over 90 days. Workload tide counts each task once per day across scheduled dates, deadlines and waiting follow-ups. Knowledge universe and Knowledge growth use the generated themes. The tree groups unclassified notes together. Idea resurfacing opens the protected Today page. An agent can nominate a note with a resurface field set to the current YYYY-MM-DD in its frontmatter. Otherwise, the dashboard favours notes matching today's projects or tags and older notes. The phone receives a daily boat scene with no note text or identifier.

The v4 feed uses /widget?v=4 and supports 200 drawing commands within a 16 KiB response, including thin cubic strokes, ellipses and three opacity levels. Earlier builds keep the v3 protocol with a 4096-byte limit and fall back to Today tasks for unsupported views. Configure WIDGET_VERSION=4 when publishing the matching APK.
