"""What online.py and update.py share to publish on Cloudflare Pages. Never put credentials on argv."""
from pathlib import Path
import json
import re
import subprocess
import sys
import shutil
import urllib.error
import urllib.request
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parents[1]
WRANGLER = ROOT / 'node_modules/.bin/wrangler'


def wrangler(*args, cwd=ROOT, value=None, capture=False):
    return subprocess.run([WRANGLER, *args], input=value, text=True, cwd=cwd,
                          stdout=subprocess.PIPE if capture else None, check=True).stdout


def deployment_host(project, host):
    # The deployment URL ties the checked hostname to the actual secret target.
    data = json.loads(wrangler('pages', 'deployment', 'list', '--json',
                              '--environment', 'production', '--project-name', project,
                              capture=True))
    if not data or data[0].get('Environment') != 'Production' or data[0].get('Branch') != 'main':
        sys.exit('Expected a Pages production deployment on main. Check the project and branch.')
    url = data[0].get('Deployment', '')
    if not re.fullmatch(r'https://[a-z0-9-]+[.]' + re.escape(host) + '/?', url):
        sys.exit('The production hostname does not match the selected Pages project.')
    return urlparse(url).hostname


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def access(host, path):
    """What Cloudflare Access answers to a stranger: (status, team, application AUD). No status: it answered the page."""
    opener = urllib.request.build_opener(NoRedirect)
    opener.addheaders = [('User-Agent', 'hyvault-setup')]  # Cloudflare blocks Python's default one
    try:
        with opener.open('https://' + host + path, timeout=15):
            return None, None, None
    except urllib.error.HTTPError as err:
        target = urlparse(err.headers.get('Location') or '')
        aud = parse_qs(target.query).get('kid', [''])[0] or err.headers.get('Cf-Access-Aud') or ''
        team = (target.hostname or '').removesuffix('.cloudflareaccess.com')
        signin = target.scheme == 'https' and (target.hostname or '').endswith('.cloudflareaccess.com') and re.fullmatch('[a-z0-9-]+', team)
        return err.code, team if signin else None, aud if re.fullmatch('[a-f0-9]{64}', aud) else None


def protected(host, path, team, widget=False):
    code, found, _ = access(host, path)
    if widget and code in (401, 403):
        return True
    return code in (302, 303, 307) and found == team


def phone_version():
    """The number Android compares: 1.2.3 in build.gradle gives 10203."""
    text = (ROOT.parent / 'android/build.gradle').read_text()
    major, minor, patch = map(int, re.search(r"^def appVersion = '(\d+)\.(\d+)\.(\d+)'$", text, re.M).groups())
    return major * 10000 + minor * 100 + patch


def offer_phone_app(config):
    """Let phones know which version of the app the site offers."""
    config = re.sub(r'(?m)^WIDGET_VERSION\s*=.*\n?', '', config).rstrip('\n') + '\n'
    if not re.search(r'(?m)^\[vars\]$', config):
        config += '\n[vars]\n'
    return re.sub(r'(?m)^\[vars\]\n', f'[vars]\nWIDGET_VERSION = "{phone_version()}"\n', config)


def stage(folder, config, apk=None):
    """A copy to deploy: Pages refuses the [secrets] table that local development needs."""
    for name in ['dist', 'functions', 'shared', 'src']:
        shutil.copytree(ROOT / name, folder / name)
    for name in ['package.json', 'tsconfig.json']:
        shutil.copyfile(ROOT / name, folder / name)
    (folder / 'node_modules').symlink_to(ROOT / 'node_modules')
    (folder / 'wrangler.toml').write_text(offer_phone_app(config) if apk else config)
    if apk:
        shutil.copyfile(apk, folder / 'dist' / 'hyvault.apk')
