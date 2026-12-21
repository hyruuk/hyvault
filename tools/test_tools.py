import subprocess
import tempfile
import unittest
from pathlib import Path
from changes import pending
from init_data import initialize, TOOLS


class Workflow(unittest.TestCase):
    def test_isolation_and_cursor(self):
        with self.assertRaises(ValueError):
            initialize(TOOLS / 'content', 'UTC')
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / 'data'
            initialize(data,'UTC')
            with self.assertRaises(ValueError):
                initialize(data,'UTC')
            def git(*args):
                return subprocess.check_output(['git','-C',str(data),'-c','user.name=Test',
                    '-c','user.email=test@example.org','-c','commit.gpgsign=false',*args],text=True).strip()
            git('init','-q','-b','main')
            git('add','config.yaml')
            git('commit','-qm','initial')
            start = pending(data)['head']
            git('commit','-q','--allow-empty','-m','app: update')
            change = git('rev-parse','HEAD')
            git('commit','-q','--allow-empty','-m','agent: reviewed')
            self.assertEqual(pending(data,start)['commits'],[change])
            self.assertEqual(pending(data,change)['commits'],[])
            with self.assertRaises(ValueError):
                pending(data,'--all')


if __name__ == '__main__':
    unittest.main()
