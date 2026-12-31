import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import publish

HOST = 'vault-example.pages.dev'
DEPLOY = '1234abcd.' + HOST
RESULT = [{'Environment': 'Production', 'Branch': 'main', 'Deployment': 'https://' + DEPLOY}]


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
            (302, 'https://team.cloudflareaccess.com.example.org', False, False),
            (403, '', False, False), (403, '', True, True), (500, '', True, False)
        ]:
            request.side_effect = HTTPError(HOST, code, '', {'Location': destination}, None)
            self.assertEqual(publish.protected(HOST, '/', 'team', widget), expected)

    @patch('publish.os.chdir')
    @patch('publish.sys.stdin.isatty', return_value=True)
    @patch('publish.subprocess.run')
    @patch('publish.getpass', return_value='github_pat_mock')
    def test_checks_before_secrets(self, getpass, run, *_):
        args = ['vault', '', HOST, 'team', 'owner@example.org', 'a'*64, 'b'*64, 'device.access', 'example/private-data', 'PUBLISH']
        run.return_value.stdout = json.dumps(RESULT)
        for failure in range(5):
            with patch('builtins.input', side_effect=args), patch.object(
                    publish, 'protected', side_effect=[True] * failure + [False]):
                with self.assertRaises(SystemExit):
                    publish.main()
                getpass.assert_not_called()
        with patch('builtins.input', side_effect=args), patch.object(publish, 'protected', return_value=True):
            publish.main()
        upload, deploy = run.call_args_list[-2:]
        self.assertEqual(upload.args[0][1:4], ['pages','secret','bulk'])
        self.assertNotIn('github_pat_mock', str(upload.args))
        self.assertEqual(json.loads(upload.kwargs['input'])['GITHUB_TOKEN'], 'github_pat_mock')
        self.assertEqual(deploy.args[0][1:4], ['pages','deploy','dist'])


if __name__ == '__main__':
    unittest.main()
