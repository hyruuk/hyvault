import json
import re
import subprocess
import tempfile
import unittest
from pathlib import Path
from changes import pending

ROOT = Path(__file__).resolve().parents[1]


class Workflow(unittest.TestCase):
    def test_cursor(self):
        with tempfile.TemporaryDirectory() as data:
            def git(*args):
                return subprocess.check_output(['git','-C',str(data),'-c','user.name=Test',
                    '-c','user.email=test@example.org','-c','commit.gpgsign=false',*args],text=True).strip()
            git('init','-q','-b','main')
            git('commit','-q','--allow-empty','-m','initial')
            start = pending(data)['head']
            git('commit','-q','--allow-empty','-m','app: update')
            change = git('rev-parse','HEAD')
            git('commit','-q','--allow-empty','-m','agent: reviewed')
            self.assertEqual(pending(data,start)['commits'],[change])
            self.assertEqual(pending(data,change)['commits'],[])
            with self.assertRaises(ValueError):
                pending(data,'--all')


class Version(unittest.TestCase):
    def test_same_version_everywhere(self):
        root = ROOT
        version = json.loads((root / 'app/package.json').read_text())['version']
        lock = json.loads((root / 'app/package-lock.json').read_text())
        self.assertEqual((lock['version'], lock['packages']['']['version']), (version, version))
        desktop, lock = (json.loads((root / f'desktop/{name}.json').read_text()) for name in ('package', 'package-lock'))
        self.assertEqual((desktop['version'], lock['version'], lock['packages']['']['version']), (version,) * 3)
        self.assertIn(f'\nversion = "{version}"\n', (root / 'cli/pyproject.toml').read_text())
        self.assertEqual(re.search(r'^## (\d\S*)', (root / 'CHANGELOG.md').read_text(), re.M)[1], version)

    def test_phone_app_version(self):
        """The phone app keeps the version in which it last changed."""
        numbers = lambda text: tuple(map(int, text.split('.')))
        version = json.loads((ROOT / 'app/package.json').read_text())['version']
        app = re.search(r"^def appVersion = '([\d.]+)'$", (ROOT / 'android/build.gradle').read_text(), re.M)[1]
        self.assertLessEqual(numbers(app), numbers(version))
        if app == version or subprocess.run(['git','-C',str(ROOT),'rev-parse','-q','--verify',f'v{app}'],capture_output=True).returncode:
            return
        changed = subprocess.check_output(['git','-C',str(ROOT),'diff','--name-only',f'v{app}','--','android/src','android/build.gradle'],text=True)
        self.assertEqual(changed, '', f'The phone app changed since {app}: set appVersion to {version}.')


if __name__ == '__main__':
    unittest.main()
