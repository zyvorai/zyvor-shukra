// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { fixtureMode, fixtureResponse } from './fixtures';
import { ApiError, type AuthMethods, type LoginResult, type Me, type Role, type UserRecord } from './users'; // user accounts

// The API token is the credential itself. It is kept in memory for this page
// load only: sessionStorage would store that secret in clear text. A reload
// asks for it again. Any copy left by an older console is removed.
let bearer = '';

const storedToken = 'shukra-token';
try {
  sessionStorage.removeItem(storedToken);
} catch {
  /* ignore */
}

export function token(): string {
  return bearer;
}

export function setToken(value: string) {
  bearer = value;
  try {
    sessionStorage.removeItem(storedToken);
  } catch {
    /* ignore */
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  if (fixtureMode) return fixtureResponse(path, init) as T;
  const headers = new Headers(init?.headers);
  headers.set('Accept', 'application/json');
  const bearer = token();
  if (bearer) headers.set('Authorization', 'Bearer ' + bearer);
  const res = await fetch(path, { ...init, headers });
  if (res.status === 401) {
    setToken('');
    window.dispatchEvent(new Event('shukra-auth-expired'));
    throw new Error('unauthorized');
  }
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<T>;
}

export async function probe(bearer: string): Promise<'ok' | 'unauthorized' | 'unreachable'> {
  if (fixtureMode) return bearer === 'shukra' ? 'ok' : 'unauthorized';
  try {
    const res = await fetch('/api/v1/status', {
      headers: { Authorization: 'Bearer ' + bearer, Accept: 'application/json' },
    });
    if (res.status === 401) return 'unauthorized';
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) return 'unreachable';
    return 'ok';
  } catch {
    return 'unreachable';
  }
}

// ---- User accounts (marked: see docs of the users contract) ----
// A session token from a sign-in is kept exactly like an API key: in memory, through setToken.
// The password and the token are never logged, stored or put in a URL.

type SendOptions = { body?: unknown; expireOn401?: boolean };

/** Calls the daemon and returns the parsed JSON, or null for 204. Errors carry the daemon's own words. */
async function send<T>(method: string, path: string, opts: SendOptions = {}): Promise<T> {
  const init: RequestInit = { method };
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
  if (fixtureMode) return fixtureResponse(path, init) as T;
  const headers = new Headers({ Accept: 'application/json' });
  if (opts.body !== undefined) headers.set('Content-Type', 'application/json');
  const bearer = token();
  if (bearer) headers.set('Authorization', 'Bearer ' + bearer);
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiError(0, 'Could not reach shukrad. Check the URL and try again.');
  }
  if (res.ok) return (res.status === 204 ? null : await res.json()) as T;
  let message = '';
  let wait: number | undefined;
  try {
    const j = (await res.json()) as { error?: string; retryAfterSeconds?: number };
    message = j.error ?? '';
    wait = j.retryAfterSeconds;
  } catch {
    /* not JSON */
  }
  if (wait === undefined && res.status === 429) {
    const h = Number(res.headers.get('Retry-After'));
    if (Number.isFinite(h) && h > 0) wait = h;
  }
  if (res.status === 401 && opts.expireOn401 !== false) {
    setToken('');
    window.dispatchEvent(new Event('shukra-auth-expired'));
  }
  throw new ApiError(res.status, message || `The daemon answered ${res.status}.`, wait);
}

export const authMethods = () => send<AuthMethods>('GET', '/api/v1/auth/methods');

/** Signs a person in. On success the session token is kept in memory and used for every call. */
export async function loginUser(username: string, password: string): Promise<LoginResult> {
  const r = await send<LoginResult>('POST', '/api/v1/auth/login', { body: { username, password }, expireOn401: false });
  setToken(r.token);
  return r;
}

export const me = () => send<Me>('GET', '/api/v1/auth/me');
export const logout = () => send<null>('POST', '/api/v1/auth/logout');
// A wrong current password is a 401 here, and must not sign the person out.
export const changePassword = (current: string, next: string) => send<null>('POST', '/api/v1/auth/password', { body: { current, new: next }, expireOn401: false });
export const listUsers = () => send<{ users: UserRecord[] }>('GET', '/api/v1/users');
export const createUser = (name: string, password: string, role: Role) => send<UserRecord>('POST', '/api/v1/users', { body: { name, password, role } });
export const updateUser = (name: string, change: { role?: Role; password?: string }) => send<UserRecord>('PATCH', `/api/v1/users/${encodeURIComponent(name)}`, { body: change });
export const deleteUser = (name: string) => send<null>('DELETE', `/api/v1/users/${encodeURIComponent(name)}`);
