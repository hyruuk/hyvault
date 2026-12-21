"""Initialize an empty, separate Markdown workspace. No remote writes."""
import argparse
from pathlib import Path
from zoneinfo import ZoneInfo
import json

TOOLS = Path(__file__).resolve().parents[1]


def initialize(path, timezone):
    root = Path(path).expanduser().resolve()
    ZoneInfo(timezone)
    if root == TOOLS or TOOLS in root.parents:
        raise ValueError('Choose a directory outside the tools repository.')
    if root.exists() and (not root.is_dir() or any(root.iterdir())):
        raise ValueError('The destination must be empty.')
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    (root / 'config.yaml').write_text('timezone: ' + json.dumps(timezone) + '\n')
    (root / '.gitignore').write_text('.env*\n.dev.vars*\n.obsidian/\n.trash/\n*.pem\n*.key\n*.apk\n')
    for folder in ('tasks','projects','journal','briefs','watches','inbox','admin','handoff','archive',
                   'notes/fleeting','notes/permanent','notes/drafts','notes/literature','knowledge'):
        (root / folder).mkdir(parents=True)
    print(f'Initialized {root}. Use a separate private GitHub repository for this directory.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory')
    parser.add_argument('--timezone', default='UTC')
    args = parser.parse_args()
    initialize(args.directory,args.timezone)
