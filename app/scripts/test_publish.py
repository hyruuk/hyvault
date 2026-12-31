import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import online
import publish

HOST = 'vault-example.pages.dev'
DEPLOY = '1234abcd.' + HOST
RESULT = [{'Environment': 'Production', 'Branch': 'main', 'Deployment': 'https://' + DEPLOY}]
SITE = 'a' * 64
DATA = dict(version='0.10.0', project='vault', host=HOST, repo='example/private-data', email='owner@example.org')
SIGNIN = (302, 'team', SITE)


def answers(**changed):
    """Access as it should be, except for some addresses."""
    good = {'/': SIGNIN, '/api/snapshot': SIGNIN, '/api/write': SIGNIN, 'preview': (302, 'team', 'c' * 64)}
    good.update(changed)
    return lambda host, path: good['preview' if host == DEPLOY else path]


class PublishTests(unittest.TestCase):
    def test_project_binding(self):
        for changed in [{'Branch': 'test'}, {'Environment': 'Preview'},
                        {'Deployment': 'https://id.other.pages.dev'}]:
            with self.subTest(changed=changed), patch.object(
                    publish, 'wrangler', return_value=json.dumps([{**RESULT[0], **changed}])):
                with self.assertRaises(SystemExit):
                    publish.deployment_host('vault', HOST)

    @patch('publish.urllib.request.build_opener')
    def test_anonymous(self, build):
        request = build.return_value.open
        self.assertFalse(publish.protected(HOST, '/', 'team'))
        self.assertNotIn('Python', build.return_value.addheaders[0][1])
        for code, destination, expected in [
            (302, 'https://team.cloudflareaccess.com/login', True),
            (302, 'https://other.cloudflareaccess.com/login', False),
            (302, 'https://team.cloudflareaccess.com.example.org', False),
            (302, 'http://team.cloudflareaccess.com/login', False),
            (403, '', False), (500, '', False)
        ]:
            request.side_effect = HTTPError(HOST, code, '', {'Location': destination}, None)
            self.assertEqual(publish.protected(HOST, '/', 'team'), expected)
        request.side_effect = HTTPError(HOST, 302, '', {'Location': f'https://team.cloudflareaccess.com/login?kid={SITE}&x=1'}, None)
        self.assertEqual(publish.access(HOST, '/'), SIGNIN)


@patch.object(publish, 'deployment_host', return_value=DEPLOY)
class OnlineTests(unittest.TestCase):
    def run_check(self, data, access):
        with tempfile.TemporaryDirectory() as tmp, patch.object(publish, 'access', access), patch('builtins.print'):
            file = Path(tmp) / 'install.json'
            file.write_text(json.dumps(data))
            online.check(data, file)
            return json.loads(file.read_text())

    def test_check_fills_the_file(self, _):
        self.assertEqual(self.run_check(DATA, answers()), {**DATA, 'team': 'team', 'dashboard_aud': SITE})

    def test_check_refuses_what_is_open(self, _):
        opened = (None, None, None)
        for changed in [{'/': opened}, {'/api/write': opened}, {'preview': opened}]:
            with self.subTest(changed=changed), self.assertRaises(SystemExit):
                self.run_check(DATA, answers(**changed))

    @patch('builtins.print')
    @patch.object(online.sys.stdin, 'isatty', create=True, return_value=True)
    @patch.object(online, 'getpass', return_value='github_pat_mock')
    @patch.object(publish, 'wrangler')
    def test_secrets(self, wrangler, getpass, isatty, *_):
        ready = {**DATA, 'team': 'team', 'dashboard_aud': SITE}
        for data, access in [(DATA, answers()), (ready, answers(**{'/': (None, None, None)})), ({**ready, 'dashboard_aud': 'd' * 64}, answers())]:
            with patch.object(publish, 'access', access), self.assertRaises(SystemExit):
                online.secrets(data)
        isatty.return_value = False
        with patch.object(publish, 'access', answers()), self.assertRaises(SystemExit):
            online.secrets(ready)
        getpass.assert_not_called()
        wrangler.assert_not_called()
        isatty.return_value = True
        with patch.object(publish, 'access', answers()):
            online.secrets(ready)
        self.assertNotIn('github_pat_mock', str(wrangler.call_args.args))
        sent = json.loads(wrangler.call_args.kwargs['value'])
        self.assertEqual(sent['GITHUB_TOKEN'], 'github_pat_mock')
        self.assertEqual(json.loads(sent['VAULT_ACCESS']), dict(repo='example/private-data', host=HOST, team='team', email='owner@example.org',
                         dashboardAud=SITE))

    @patch('builtins.print')
    def test_create_never_takes_over_a_project(self, *_):
        with patch.object(publish, 'wrangler', return_value='[{"Project Name": "vault"}]') as wrangler:
            with self.assertRaises(SystemExit):
                online.create(DATA)
            self.assertEqual(wrangler.call_count, 1)


if __name__ == '__main__':
    unittest.main()
