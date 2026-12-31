import { emailEnabled } from './alerts';
// Thin client for the Pages Functions API.

import { snapshotFromTarball } from '../functions/lib/snapshot';
import type { ChangesPage } from '../functions/api/changes';
import type { ChangedFile } from '../shared/changes';
import type { Change, CreateRequest, Snapshot, WriteRequest, WriteResponse } from '../shared/types';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function request(method: 'GET' | 'POST', url: string, body?: unknown): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json', ...(emailEnabled() ? {'X-Hyvault-Alert':'1'} : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      redirect: 'manual',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'offline', 'No connection.');
  }
  if (res.type === 'opaqueredirect' || res.status === 401 ||
      (res.status === 403 && !res.headers.get('Content-Type')?.includes('application/json'))) {
    throw new ApiError(401, 'access', 'Sign in again, then retry.');
  }
  return res;
}

async function parseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON (e.g. an Access login page) */
  }
  if (!res.ok || data === null) {
    const e = (data ?? {}) as { error?: string; message?: string };
    throw new ApiError(res.status, e.error ?? 'http', e.message ?? `HTTP ${res.status}`);
  }
  return data as T;
}

async function call<T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<T> {
  return parseJson(await request(method, url, body));
}

async function snapshot(fresh = false): Promise<Snapshot> {
  const res = await request('GET', `/api/snapshot${fresh ? '?fresh=1' : ''}`);
  if (!res.ok || res.headers.get('Content-Type') !== 'application/gzip') return parseJson(res);
  try {
    const repo = res.headers.get('X-Vault-Repo');
    const ref = res.headers.get('X-Vault-Ref');
    const sha = res.headers.get('X-Vault-Sha');
    if (!repo || !ref || !sha || !/^[0-9a-f]{40}$/.test(sha)) throw new Error();
    return await snapshotFromTarball(new Uint8Array(await res.arrayBuffer()), {
      repo: decodeURIComponent(repo), ref: decodeURIComponent(ref), sha,
    });
  } catch {
    throw new ApiError(502, 'invalid_archive', 'Could not open the vault archive. Try reloading.');
  }
}

/**
 * The branch the page's snapshot came from. Every write carries it, and the
 * server refuses (409 `other_ref`) a write meant for another branch.
 */
export const loaded: { ref?: string } = {};

export interface WidgetResponse {
  settings: import('../shared/widget').WidgetSettings;
  sha: string | null;
}

export const api = {
  widgetSettings: () => call<WidgetResponse>('GET', '/api/widget-settings'),
  saveWidgetSettings: (data: WidgetResponse, ref: string) =>
    call<WidgetResponse & { commit: string }>('POST', '/api/widget-settings', { ...data, ref }),
  snapshot,
  write: (req: WriteRequest) => call<WriteResponse>('POST', '/api/write', { ...req, ref: loaded.ref }),
  create: (req: CreateRequest) => call<WriteResponse>('POST', '/api/create', { ...req, ref: loaded.ref }),
  commit: (changes: Change[], message: string) => call<WriteResponse>('POST', '/api/commit', { changes, message, ref: loaded.ref }),
  changes: (by: string, page: number) => call<ChangesPage>('GET', `/api/changes?by=${encodeURIComponent(by)}&page=${page}`),
  changedFiles: (commit: string) => call<{ files: ChangedFile[] }>('GET', `/api/changes?commit=${commit}`),
  undo: (commit: string, paths: string[], message: string) => call<WriteResponse>('POST', '/api/undo', { commit, paths, message, ref: loaded.ref }),
  refuse: (what: { a: string; b: string } | { paper: string }, message: string) =>
    call<{ commit: string; pairs: Array<[string, string]>; papers?: string[] }>('POST', '/api/refuse', { ...what, message, ref: loaded.ref }),
};
