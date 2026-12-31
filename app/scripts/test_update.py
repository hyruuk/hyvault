import json
from pathlib import Path
import tempfile
import tomllib
import unittest

import update

INSTALL = dict(version='0.10.0', project='my-vault', host='my-vault.pages.dev', team='team',
               repo='example/private-data', timezone='Europe/Paris', owner_id='sam', agent_id='helper',
               agent_name='Helper')


class UpdateTests(unittest.TestCase):
    def read(self, data):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'install.json'
            path.write_text(json.dumps(data))
            return update.load(path)

    def test_installation_file(self):
        self.assertEqual(self.read(INSTALL), INSTALL)
        self.assertEqual(self.read({**INSTALL, 'widget_version': 10}), INSTALL)
        for changed in [{'version': '0.10'}, {'host': 'example.org'}, {'token': 'x'}, {'agent_id': 'A b'},
                        {'agent_name': 'a"\nb'}, {'repo': None}]:
            with self.subTest(changed=changed), self.assertRaises(SystemExit):
                self.read({**INSTALL, **changed})

    def test_config(self):
        config = tomllib.loads(update.wrangler_config(INSTALL))
        self.assertEqual(config['name'], 'my-vault')
        self.assertNotIn('secrets', config)
        self.assertEqual(config['vars'], dict(VAULT_REPO='example/private-data', VAULT_REF='main',
                         HYVAULT_TIMEZONE='Europe/Paris', HYVAULT_AGENT='helper'))
        env = update.build_env(INSTALL)
        self.assertEqual((env['VITE_OWNER_ID'], env['VITE_AGENT_ID'], env['VITE_AGENT_NAME']), ('sam', 'helper', 'Helper'))

    def test_phone_app(self):
        number = update.publish.phone_version()
        for config in [update.wrangler_config(INSTALL), 'name = "x"\n', '[vars]\nWIDGET_VERSION = "3"\nA = "b"\n']:
            offered = tomllib.loads(update.publish.offer_phone_app(config))
            self.assertEqual(offered['vars']['WIDGET_VERSION'], str(number))
        self.assertGreater(number, 1500)

    def test_wrong_version(self):
        with self.assertRaises(SystemExit):
            update.release('99.0.0')


if __name__ == '__main__':
    unittest.main()
