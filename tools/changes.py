"""Emit dashboard commit IDs from a local private checkout, in processing order."""
import argparse
import json
from pathlib import Path
import re
import subprocess


def pending(directory, since=None):
    def git(*args):
        return subprocess.check_output(['git', '-C', str(directory), *args], text=True).strip()

    head = git('rev-parse', '--verify', 'HEAD')
    if since:
        if not re.fullmatch('[a-f0-9]{40}|[a-f0-9]{64}', since):
            raise ValueError('Expected a full Git commit ID.')
        git('merge-base', '--is-ancestor', since, head)
    revision = since + '..' + head if since else head
    ids = git('log','--reverse','--no-merges','--format=%H','--grep=^app: ',revision)
    return dict(head=head, commits=ids.splitlines())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory',type=Path)
    parser.add_argument('--since',help='Last successfully processed head (exclusive)')
    args = parser.parse_args()
    print(json.dumps(pending(args.directory,args.since)))
