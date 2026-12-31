"""Put a private dashboard on Cloudflare for the first time, in steps that an assistant can run with its owner.

  python3 scripts/online.py create  FILE   a new Pages project, with an empty page
  python3 scripts/online.py check   FILE   is everything behind a sign-in? What is missing, in words
  python3 scripts/online.py secrets FILE   asks for the GitHub token, hidden: run by the owner, in their own terminal

FILE is .hyvault/install.json in the private data repository, the one that
update.py reads. It never holds a credential. `check` writes in it what
Cloudflare shows to anyone: the team, and the identifiers of the applications.
Then update.py publishes the dashboard.
"""
import argparse
from getpass import getpass
import json
import os
from pathlib import Path
import sys
import tempfile

import publish
import update


def create(data):
    known = json.loads(publish.wrangler('pages', 'project', 'list', '--json', capture=True) or '[]')
    if any(data['project'] in (p.get('Project Name'), p.get('name')) for p in known):
        sys.exit(f'{data["project"]} exists already in this Cloudflare account. Choose another name, or go on with `check`.')
    with tempfile.TemporaryDirectory() as path:
        publish.wrangler('pages', 'project', 'create', data['project'], '--production-branch', 'main', cwd=path)
        folder = Path(path) / 'public'
        folder.mkdir()
        (folder / 'index.html').write_text('Private dashboard setup')
        publish.wrangler('pages', 'deploy', 'public', '--project-name', data['project'], '--branch', 'main', cwd=path)
    print(f'An empty page is online. If the address above is not {data["host"]}, correct "host" in the file.\n'
          'Nothing private is there yet. Next: put it behind a sign-in (app/MOBILE.md), then run `check`.')


def look(data):
    """What is still open or missing, and what the answers say about the applications."""
    wrong, found = [], {}
    host = data['host']
    for path in ['/', '/api/snapshot', '/api/write']:
        code, team, aud = publish.access(host, path)
        if code not in (302, 303, 307) or not team:
            wrong.append(f'{path} is open to anyone: the production address {host} needs an Access application of its own.')
        elif path == '/':
            found = {'team': team, 'dashboard_aud': aud}
    code, _, aud = publish.access(host, '/widget')
    if data.get('widget_client'):
        if code not in (401, 403) or not aud:
            wrong.append('/widget has no application of its own with a Service Auth policy, or that policy also lets people sign in.')
        elif aud == found.get('dashboard_aud'):
            wrong.append('/widget answers with the application of the whole site: create a separate one for this path.')
        else:
            found['widget_aud'] = aud
    elif code is None:
        wrong.append('/widget is open to anyone.')
    preview = publish.deployment_host(data['project'], host)
    code, team, _ = publish.access(preview, '/')
    if code not in (302, 303, 307) or not team:
        wrong.append(f'The addresses of each version, such as {preview}, are open: turn on the Access policy for previews too.')
    for key in ('team', 'dashboard_aud', 'widget_aud'):
        if data.get(key) and found.get(key) and data[key] != found[key]:
            print(f'{key} changed: {data[key]} is now {found[key]}.')
    return wrong, {k: v for k, v in found.items() if v}


def check(data, file):
    wrong, found = look(data)
    for line in wrong:
        print('- ' + line)
    if wrong:
        sys.exit('Not ready. A change of Access can take a minute to show.')
    kept = json.loads(file.read_text())
    if not data.get('widget_client'):
        kept.pop('widget_aud', None)
    file.write_text(json.dumps({**kept, **found}, indent=2, ensure_ascii=False) + '\n')
    print(f'Everything at {data["host"]} asks for a sign-in. {file.name} is up to date.')
    if not data.get('email'):
        print('Still missing in the file: "email", the only address allowed to sign in.')
    print('Next: the owner runs `secrets` in their own terminal.')


def secrets(data):
    if not sys.stdin.isatty():
        sys.exit('Run this yourself, in your own terminal: it asks for a secret that nobody else should see.')
    for key in ('email', 'dashboard_aud'):
        if not data.get(key):
            sys.exit(f'"{key}" is missing in the file. Run `check` first.')
    wrong, found = look(data)
    if wrong or any(data.get(k) != v for k, v in found.items()):
        sys.exit('The sign-in is not in place, or changed since. Run `check` again.')
    config = dict(repo=data['repo'], host=data['host'], team=data['team'], email=data['email'], dashboardAud=data['dashboard_aud'],
                  widgetAud=data.get('widget_aud', '') if data.get('widget_client') else '', widgetClient=data.get('widget_client', ''))
    print(f'{data["email"]} alone will read and write {data["repo"]} at https://{data["host"]}.')
    token = getpass('GitHub token for that repository (github_pat_…, stays hidden) > ').strip()
    if not token.startswith('github_pat_'):
        sys.exit('Expected a fine-grained token, starting with github_pat_.')
    # Both in one production update, with no secret in a file or an argument.
    publish.wrangler('pages', 'secret', 'bulk', '--project-name', data['project'],
                     value=json.dumps({'VAULT_ACCESS': json.dumps(config), 'GITHUB_TOKEN': token}))
    print('Saved on Cloudflare. Next: publish with update.py.')


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('step', choices=['create', 'check', 'secrets'])
    parser.add_argument('file', type=Path)
    args = parser.parse_args()
    data = update.load(args.file)
    os.environ['WRANGLER_SEND_METRICS'] = 'false'
    if not publish.WRANGLER.exists():
        sys.exit('Run `npm ci` in the app folder first.')
    if args.step == 'create':
        create(data)
    elif args.step == 'check':
        check(data, args.file)
    else:
        secrets(data)


if __name__ == '__main__':
    main()
