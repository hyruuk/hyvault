"""Publish a direct-upload Pages project. Never put credentials on argv."""
from pathlib import Path
from getpass import getpass
import json
import os
import re
import subprocess
import sys
import shutil
import tempfile
import urllib.error
import urllib.request
from urllib.parse import urlparse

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


def protected(host, path, team, widget=False):
    opener = urllib.request.build_opener(NoRedirect)
    opener.addheaders = [('User-Agent', 'hyvault-setup')]  # Cloudflare blocks Python's default one
    try:
        with opener.open('https://' + host + path, timeout=15):
            return False
    except urllib.error.HTTPError as err:
        if widget and err.code in (401, 403):
            return True
        target = urlparse(err.headers.get('Location', ''))
        return err.code in (302, 303, 307) and target.scheme == 'https' and target.hostname == team + '.cloudflareaccess.com'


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


def ask(label, pattern):
    v = input(label + ' > ').strip()
    if not re.fullmatch(pattern, v):
        sys.exit('Invalid value. Stopping.')
    return v


def main():
    os.chdir(ROOT)
    os.environ['WRANGLER_SEND_METRICS'] = 'false'
    if not WRANGLER.exists():
        subprocess.run(['npm', 'ci'], check=True)
    subprocess.run(['npm','run','check'], check=True)
    apk = os.environ.get('HYVAULT_APK')
    if apk:
        source = Path(apk).expanduser()
        if not source.is_absolute() or source.suffix != '.apk' or not source.is_file():
            sys.exit('HYVAULT_APK must point to a signed APK with an absolute path.')
        apk = source
    wrangler('pages','project','list')
    project = ask('Pages project name', r'[a-z0-9][a-z0-9-]{0,57}')
    mode = ask('Type NEW to create it or press Enter to use an existing vault project', r'(?:NEW)?')
    if mode == 'NEW':
        with tempfile.TemporaryDirectory() as path:
            wrangler('pages','project','create',project,'--production-branch','main', cwd=path)
            folder = Path(path) / 'public'
            folder.mkdir()
            (folder/'index.html').write_text('Private dashboard setup')
            wrangler('pages','deploy','public','--project-name',project,'--branch','main',cwd=path)
    print('Configure Access now using MOBILE.md. Only a placeholder should be online for a new project.')
    host = ask('Production hostname without https://', r'[a-z0-9-]+[.]pages[.]dev')
    team = ask('Zero Trust team slug',r'[a-z0-9-]+')
    email = ask('Only allowed email',r'[^\s@]+@[^\s@]+')
    audience = ask('Dashboard AUD',r'[A-Fa-f0-9]{64}')
    phone = input('Widget AUD (blank disables widget) > ').strip()
    if phone and (not re.fullmatch(r'[A-Fa-f0-9]{64}',phone) or phone == audience):
        sys.exit('Use a separate widget application.')
    client = ask('Widget client ID (not the secret)', r'[a-zA-Z0-9_-]+[.]access') if phone else ''
    preview = deployment_host(project, host)
    if not protected(preview, '/', team):
        sys.exit('Deployment URL is exposed. Enable Access for preview deployments.')
    for path in ['/', '/api/snapshot', '/api/write', '/widget']:
        if not protected(host, path, team, bool(phone and path == '/widget')):
            sys.exit('Access check failed on '+path+'. Check policies before retrying.')
    repo = ask('Private data repository (owner/repository)', r'[A-Za-z0-9-]+/[A-Za-z0-9_.-]+')
    config = dict(repo=repo,host=host,team=team,email=email,dashboardAud=audience,widgetAud=phone,widgetClient=client)
    if not sys.stdin.isatty():
        sys.exit('Use an interactive terminal.')
    if input(f'Publish main for {project} at {host}? Type PUBLISH > ') != 'PUBLISH':
        return
    token = getpass(f'Fine-grained GitHub token for {repo} (hidden) > ').strip()
    if not token.startswith('github_pat_'):
        sys.exit('Expected a fine-grained repository token.')
    # Set both bindings in one production update, with no secret files or arguments.
    wrangler('pages', 'secret', 'bulk', '--project-name', project,
             value=json.dumps({'VAULT_ACCESS': json.dumps(config), 'GITHUB_TOKEN': token}))
    with tempfile.TemporaryDirectory() as path:
        text = (ROOT / 'wrangler.toml').read_text()
        folder = Path(path)
        stage(folder, re.sub(r'(?ms)^\[secrets\].*?(?=^\[|\Z)', '', text), apk)
        wrangler('pages','deploy','dist','--project-name',project,'--branch','main', cwd=folder)
    print('Verify the authenticated dashboard at https://' + host)


if __name__ == '__main__':
    main()
