import { expect, it, vi } from 'vitest';
import { vaultCopy } from '../functions/lib/copy';

const head = 'a'.repeat(40);
const ask = async (config: string | null, query = '') => {
  const gh = {
    resolveRef: async () => head,
    getFile: vi.fn(async (path: string) => (config === null ? null : { path, sha: 'x', text: config })),
    archive: vi.fn(async () => new Blob(['vault']).stream()),
  };
  const res = await vaultCopy(new Request('https://example.org/widget?copy=1' + query), gh as never, 'main');
  return { res, gh };
};

it('gives the phone a copy only when the vault says so', async () => {
  for (const config of [null, '', 'language: en', 'phone_search: false', "phone_search: 'yes'"]) {
    const { res, gh } = await ask(config);
    expect(res.status).toBe(403);
    expect(gh.archive).not.toHaveBeenCalled();
  }
  const { res, gh } = await ask('phone_search: true');
  expect([res.status, res.headers.get('X-Vault-Commit'), await res.text()]).toEqual([200, head, 'vault']);
  expect(gh.getFile).toHaveBeenCalledWith('config.yaml', head);
});

it('sends nothing when the phone already has it', async () => {
  const { res, gh } = await ask('phone_search: true', '&since=' + head);
  expect(res.status).toBe(204);
  expect(gh.archive).not.toHaveBeenCalled();
  expect((await ask('phone_search: true', '&since=../x')).res.status).toBe(400);
});
