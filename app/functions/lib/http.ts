// Request plumbing shared by the API handlers.

import { GitHub, HttpError } from './github';

export interface Env {
  VAULT_ACCESS?: string;
  LOCAL_DEV?: string;
  HYVAULT_AGENT?: string;
  HYVAULT_RESEND_KEY?: string;
  HYVAULT_TIMEZONE?: string;
  WIDGET_VERSION?: string;
  GITHUB_TOKEN?: string;
  VAULT_REPO?: string;
  VAULT_REF?: string;
  /** another way to the vault: the app gives its own */
  gh?: GitHub;
}

/** The subset of the Pages Functions context the handlers use. */
export interface Ctx {
  request: Request;
  env: Env;
}

export function repoOf(env: Env): string {
  const repo = env.VAULT_REPO || (env.VAULT_ACCESS ? JSON.parse(env.VAULT_ACCESS).repo : '');
  if (typeof repo !== 'string' || !/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/.test(repo) || repo.endsWith('/..') || repo.endsWith('/.'))
    throw new HttpError(500, 'missing_repo', 'Configure VAULT_REPO as owner/repository');
  return repo;
}
export const refOf = (env: Env) => env.VAULT_REF || 'main';

export function github(env: Env, fetchFn?: ConstructorParameters<typeof GitHub>[2]): GitHub {
  if (env.gh) return env.gh;
  if (!env.GITHUB_TOKEN) throw new HttpError(500, 'no_token', 'GITHUB_TOKEN is not set');
  return new GitHub(env.GITHUB_TOKEN, repoOf(env), fetchFn,
    env.HYVAULT_AGENT ? { recipient: env.HYVAULT_AGENT, timeZone: env.HYVAULT_TIMEZONE } : undefined);
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export function fail(err: unknown): Response {
  if (err instanceof HttpError) return json({ error: err.code, message: err.message }, err.status);
  const message = err instanceof Error ? err.message : String(err);
  return json({ error: 'internal', message }, 500);
}

export async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new HttpError(400, 'bad_json', 'request body is not JSON');
  }
}

export function bad(message: string): HttpError {
  return new HttpError(400, 'bad_request', message);
}

/**
 * The write guard: the page sends the branch its snapshot came from (`ref`);
 * a page loaded from another branch (the server was restarted with another
 * VAULT_REF meanwhile) must not write here. A request without `ref` (a
 * script, an old page) is let through.
 */
export function refMismatch(sent: unknown, served: string): boolean {
  return sent !== undefined && sent !== null && sent !== served;
}

export const OTHER_REF_MESSAGE = 'This page was on a different branch. Reloaded';

export function checkRef(body: { ref?: unknown }, env: Env): void {
  if (refMismatch(body.ref, refOf(env))) throw new HttpError(409, 'other_ref', OTHER_REF_MESSAGE);
}

/** Every commit from the app is prefixed `app: `. */
export function appMessage(message: unknown): string {
  const m = typeof message === 'string' ? message.trim() : '';
  if (!m) throw bad('message is required');
  return m.startsWith('app: ') ? m : `app: ${m}`;
}
