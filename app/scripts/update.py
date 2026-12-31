"""Publish a tagged hyvault version to an existing private installation.

The installation file lives in the private data repository. It holds names and
settings, never credentials: the secrets set by online.py stay on Cloudflare.
"""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

import publish

ROOT = publish.ROOT
ROLE = r'[a-z][a-z0-9-]{0,39}'
NAME = r'[^\n"<>]{1,40}'
FIELDS = {  # name: (pattern, required)
    'version': (r'\d+\.\d+\.\d+', True),
    'project': (r'[a-z0-9][a-z0-9-]{0,57}', True),
    'host': (r'[a-z0-9-]+[.]pages[.]dev', True),
    'team': (r'[a-z0-9-]+', False),
    'repo': (r'[A-Za-z0-9-]+/[A-Za-z0-9_.-]+', True),
    'ref': (r'[A-Za-z0-9_./-]+', False),
    'timezone': (r'[A-Za-z0-9_+/-]+', False),
    'owner_id': (ROLE, False),
    'agent_id': (ROLE, False),
    'agent_name': (NAME, False),
    'code_name': (NAME, False),
    # filled by online.py, for the sign-in
    'email': (r'[^\s@]+@[^\s@]+', False),
    'dashboard_aud': (r'[a-f0-9]{64}', False),
    'widget_aud': (r'[a-f0-9]{64}', False),
    'widget_client': (r'[a-zA-Z0-9_-]+[.]access', False),
}


def load(path):
    data = json.loads(Path(path).read_text())
    if data.pop('widget_version', None):
        print('widget_version is no longer used: you can remove it from the installation file.')
    for key in data:
        if key not in FIELDS:
            sys.exit(f'Unknown setting {key!r} in the installation file.')
    for key, (pattern, required) in FIELDS.items():
        value = data.get(key)
        if value is None and not required:
            continue
        if not re.fullmatch(pattern, str(value or '')):
            sys.exit(f'Missing or invalid {key!r} in the installation file.')
    return data


def wrangler_config(data):
    date = re.search(r'^compatibility_date = "([\d-]+)"$', (ROOT / 'wrangler.toml').read_text(), re.M)[1]
    values = dict(VAULT_REPO=data['repo'], VAULT_REF=data.get('ref', 'main'),
                  HYVAULT_TIMEZONE=data.get('timezone', 'UTC'))
    if data.get('agent_id'):
        values['HYVAULT_AGENT'] = data['agent_id']
    lines = [f'name = {json.dumps(data["project"])}', 'pages_build_output_dir = "dist"',
             f'compatibility_date = "{date}"', '', '[vars]']
    return '\n'.join(lines + [f'{k} = {json.dumps(v)}' for k, v in values.items()]) + '\n'


def build_env(data):
    names = dict(owner_id='VITE_OWNER_ID', agent_id='VITE_AGENT_ID',
                 agent_name='VITE_AGENT_NAME', code_name='VITE_CODE_NAME')
    return {**os.environ, **{env: data[key] for key, env in names.items() if data.get(key)}}


def release(version):
    """The checkout must be exactly the tagged version, with no local change."""
    def git(*args):
        return subprocess.run(['git', '-C', str(ROOT), *args], text=True, check=True,
                              stdout=subprocess.PIPE).stdout.strip()
    if json.loads((ROOT / 'package.json').read_text())['version'] != version:
        sys.exit(f'This checkout is not hyvault {version}. Check out v{version} or change the installation file.')
    if git('status', '--porcelain'):
        sys.exit('Commit or remove local changes first.')
    if f'v{version}' not in git('tag', '--points-at', 'HEAD').splitlines():
        sys.exit(f'Check out the tag v{version} first.')
    return git('rev-parse', 'HEAD')


def check_access(data):
    if not data.get('team'):
        sys.exit('"team" is missing in the installation file: run online.py check first.')
    for path in ['/', '/api/snapshot', '/widget']:
        if not publish.protected(data['host'], path, data['team'], path == '/widget'):
            sys.exit(f'{path} is not protected by Access. Fix the policies before going on.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('installation', type=Path, help='installation JSON file in the private data repository')
    parser.add_argument('--dry-run', action='store_true', help='check and build without publishing')
    parser.add_argument('--no-phone', action='store_true', help='do not offer the phone app on the site')
    args = parser.parse_args()
    data = load(args.installation)
    commit = release(data['version'])
    apk = os.environ.get('HYVAULT_APK')
    if args.no_phone:
        apk = None
    elif not (apk and Path(apk).is_file() and apk.endswith('.apk')):
        sys.exit('Set HYVAULT_APK to the signed APK, or add --no-phone if you do not use the phone app.')
    os.environ['WRANGLER_SEND_METRICS'] = 'false'
    if not publish.WRANGLER.exists():
        subprocess.run(['npm', 'ci'], cwd=ROOT, check=True)
    subprocess.run(['npm', 'run', 'check'], cwd=ROOT, check=True)
    subprocess.run(['npm', 'run', 'build'], cwd=ROOT, check=True,
                   env={**build_env(data), **({'VITE_PHONE_APP': '1'} if apk else {})})
    with tempfile.TemporaryDirectory() as path:
        folder = Path(path)
        publish.stage(folder, wrangler_config(data), apk)
        if args.dry_run:
            print(f'hyvault {data["version"]} is ready for {data["project"]}. Nothing was published.')
            return
        check_access(data)
        publish.wrangler('pages', 'deploy', 'dist', '--project-name', data['project'], '--branch', 'main',
                         '--commit-hash', commit, '--commit-message', f'hyvault {data["version"]}', cwd=folder)
    check_access(data)
    print(f'hyvault {data["version"]} is online at https://{data["host"]}')


if __name__ == '__main__':
    main()
