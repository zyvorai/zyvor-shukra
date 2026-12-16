// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { ApiError, NAME_RE, passwordProblem, ROLES, type Me, type Role, type UserRecord } from './users';

/** Sample answers for the account endpoints. Fixture mode only. The sample password is published in the Login help. */

const SAMPLE_PASSWORD = 'shukra';

let list: UserRecord[] = [
  { name: 'admin', role: 'admin', createdAt: '2026-09-01T08:00:00Z', createdBy: 'shukractl', lastLoginAt: '2026-09-19T09:30:00Z' },
  { name: 'viewer', role: 'readonly', createdAt: '2026-09-02T10:15:00Z', createdBy: 'admin', lastLoginAt: '2026-09-18T16:05:00Z' },
  { name: 'carol', role: 'readonly', createdAt: '2026-09-10T12:40:00Z', createdBy: 'admin', lastLoginAt: '' },
];

/** The signed-in user, or null when the caller is the sample API key (which is an admin key). */
let session: { user: string; role: Role } | null = null;
const passwords: Record<string, string> = { admin: SAMPLE_PASSWORD, viewer: SAMPLE_PASSWORD };

const bodyOf = (init?: RequestInit): Record<string, string> => {
  try {
    return JSON.parse(String(init?.body || '{}'));
  } catch {
    return {};
  }
};

const mustBeAdmin = () => {
  if (session && session.role !== 'admin') throw new ApiError(403, 'admin only');
};

/** The sample answer for an account endpoint. undefined means the path is not one of these. null means 204. */
export function usersFixture(url: URL, init?: RequestInit): unknown {
  const method = (init?.method || 'GET').toUpperCase();
  const path = url.pathname;
  if (path === '/api/v1/auth/methods') return { available: true, password: true, bootstrap: false };
  if (path === '/api/v1/auth/login' && method === 'POST') {
    const b = bodyOf(init);
    const known = list.find((u) => u.name === b.username);
    if (!known || (passwords[b.username] ?? SAMPLE_PASSWORD) !== b.password) throw new ApiError(401, 'invalid username or password');
    session = { user: known.name, role: known.role };
    return { token: `sample-session-${known.name}`, user: known.name, role: known.role, expiresAt: '2026-09-19T21:42:10Z' };
  }
  if (path === '/api/v1/auth/me') {
    return session ? ({ user: session.user, role: session.role, via: 'user', expiresAt: '2026-09-19T21:42:10Z' } satisfies Me) : ({ user: '', role: 'admin', via: 'key' } satisfies Me);
  }
  if (path === '/api/v1/auth/logout') {
    session = null;
    return null;
  }
  if (path === '/api/v1/auth/password' && method === 'POST') {
    if (!session) throw new ApiError(400, 'API keys have no password');
    const b = bodyOf(init);
    if ((passwords[session.user] ?? SAMPLE_PASSWORD) !== b.current) throw new ApiError(401, 'the current password is wrong');
    const p = passwordProblem(b.new ?? '');
    if (p) throw new ApiError(400, p);
    passwords[session.user] = b.new;
    return null;
  }
  if (path === '/api/v1/users' && method === 'GET') {
    mustBeAdmin();
    return { users: list };
  }
  if (path === '/api/v1/users' && method === 'POST') {
    mustBeAdmin();
    const b = bodyOf(init);
    if (!NAME_RE.test(b.name ?? '')) throw new ApiError(400, 'invalid name');
    const p = passwordProblem(b.password ?? '');
    if (p) throw new ApiError(400, p);
    if (!ROLES.includes(b.role as Role)) throw new ApiError(400, 'role must be admin or readonly');
    if (list.some((u) => u.name === b.name)) throw new ApiError(409, 'that user already exists');
    const row: UserRecord = { name: b.name, role: b.role as Role, createdAt: new Date().toISOString(), createdBy: session?.user || 'api key', lastLoginAt: '' };
    list = [...list, row];
    passwords[b.name] = b.password;
    return row;
  }
  const m = /^\/api\/v1\/users\/([^/]+)$/.exec(path);
  if (m) {
    mustBeAdmin();
    const name = decodeURIComponent(m[1]);
    const row = list.find((u) => u.name === name);
    if (!row) throw new ApiError(404, 'no such user');
    if (method === 'DELETE') {
      if (session?.user === name) throw new ApiError(400, 'you cannot delete your own account');
      list = list.filter((u) => u.name !== name);
      return null;
    }
    if (method === 'PATCH') {
      const b = bodyOf(init);
      if (b.role !== undefined) {
        if (!ROLES.includes(b.role as Role)) throw new ApiError(400, 'role must be admin or readonly');
        if (session?.user === name && b.role !== 'admin') throw new ApiError(400, 'you cannot demote your own account');
      }
      if (b.password !== undefined) {
        if (session?.user === name) throw new ApiError(400, 'change your own password from the account menu, which asks for the current one');
        const p = passwordProblem(b.password);
        if (p) throw new ApiError(400, p);
        passwords[name] = b.password;
      }
      const next = { ...row, role: (b.role as Role) ?? row.role };
      list = list.map((u) => (u.name === name ? next : u));
      return next;
    }
  }
  return undefined;
}
