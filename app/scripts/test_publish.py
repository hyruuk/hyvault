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
SITE, PHONE = 'a' * 64, 'b' * 64
DATA = dict(version='0.10.0', project='vault', host=HOST, repo='example/private-data', email='owner@example.org')
SIGNIN = (302, 'team', SITE)


def answers(**changed):
    """Access as it should be, except for some addresses."""
    good = {'/': SIGNIN, '/api/snapshot': SIGNIN, '/api/write': SIGNIN, '/widget': (401, None, PHONE), 'preview': (302, 'team', 'c' * 64)}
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
        for code, destination, widget, expected in [
            (302, 'https://team.cloudflareaccess.com/login', False, True),
            (302, 'https://other.cloudflareaccess.com/login', False, False),
            (302, 'https://team.cloudflareaccess.com.example.org', False, False),
            (302, 'http://team.cloudflareaccess.com/login', False, False),
            (403, '', False, False), (403, '', True, True), (500, '', True, False)
        ]:
            request.side_effect = HTTPError(HOST, code, '', {'Location': destination}, None)
            self.assertEqual(publish.protected(HOST, '/', 'team', widget), expected)
        request.side_effect = HTTPError(HOST, 302, '', {'Location': f'https://team.cloudflareaccess.com/login?kid={SITE}&x=1'}, None)
        self.assertEqual(publish.access(HOST, '/'), SIGNIN)
        request.side_effect = HTTPError(HOST, 401, '', {'Cf-Access-Aud': PHONE}, None)
        self.assertEqual(publish.access(HOST, '/widget'), (401, None, PHONE))


@patch.object(publish, 'deployment_host', return_value=DEPLOY)
class OnlineTests(unittest.TestCase):
    def run_check(self, data, access):
        with tempfile.TemporaryDirectory() as tmp, patch.object(publish, 'access', access), patch('builtins.print'):
            file = Path(tmp) / 'install.json'
            file.write_text(json.dumps(data))
            online.check(data, file)
            return json.loads(file.read_text())

    def test_check_fills_the_file(self, _):
        self.assertEqual(self.run_check(DATA, answers(**{'/widget': SIGNIN})), {**DATA, 'team': 'team', 'dashboard_aud': SITE})
        phone = {**DATA, 'widget_client': 'x.access'}
        self.assertEqual(self.run_check(phone, answers()), {**phone, 'team': 'team', 'dashboard_aud': SITE, 'widget_aud': PHONE})

    def test_check_refuses_what_is_open(self, _):
        phone = {**DATA, 'widget_client': 'x.access'}
        opened = (None, None, None)
        for data, changed in [(DATA, {'/': opened}), (DATA, {'/api/write': opened}), (DATA, {'/widget': opened}), (DATA, {'preview': opened}),
                              (phone, {'/widget': SIGNIN}), (phone, {'/widget': (403, None, SITE)}), (phone, {'/widget': (403, None, None)})]:
            with self.subTest(changed=changed), self.assertRaises(SystemExit):
                self.run_check(data, answers(**changed))

    @patch('builtins.print')
    @patch.object(online.sys.stdin, 'isatty', create=True, return_value=True)
    @patch.object(online, 'getpass', return_value='github_pat_mock')
    @patch.object(publish, 'wrangler')
    def test_secrets(self, wrangler, getpass, isatty, *_):
        ready = {**DATA, 'team': 'team', 'dashboard_aud': SITE, 'widget_client': 'x.access', 'widget_aud': PHONE}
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
                         dashboardAud=SITE, widgetAud=PHONE, widgetClient='x.access'))

    @patch('builtins.print')
    def test_create_never_takes_over_a_project(self, *_):
        with patch.object(publish, 'wrangler', return_value='[{"Project Name": "vault"}]') as wrangler:
            with self.assertRaises(SystemExit):
                online.create(DATA)
            self.assertEqual(wrangler.call_count, 1)


if __name__ == '__main__':
    unittest.main()
