import { expect, it } from 'vitest';
import { repoOf } from '../functions/lib/http';
import { handoffPath } from '../shared/paths';
import { incoming } from '../src/lib/data';
import { OWNER_ID, AGENT_ID } from '../src/roles';

it('requires a configured private repository', () => {
  expect(() => repoOf({})).toThrow();
  expect(() => repoOf({VAULT_REPO:'https://example.org/a/b'})).toThrow();
  expect(repoOf({VAULT_ACCESS:JSON.stringify({repo:'example/private-data'})})).toBe('example/private-data');
  expect(repoOf({VAULT_REPO:'example/test-data'})).toBe('example/test-data');
});

it('addresses messages with configured roles', () => {
  const path = handoffPath('2030-01-02', '10:00', AGENT_ID, OWNER_ID, 'Review');
  const message = { type:'handoff', path, sha:'', body:'', fm:{from:AGENT_ID, to:OWNER_ID} };
  expect(path).toBe('handoff/20300102-1000-'+AGENT_ID+'-to-'+OWNER_ID+'-review.md');
  expect(incoming(message)).toBe(true);
  expect(incoming({...message, fm:{from:OWNER_ID,to:AGENT_ID}})).toBe(false);
});
