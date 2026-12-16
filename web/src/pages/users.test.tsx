// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import Users, { UsersTable } from './Users';
import type { Me, UserRecord } from '../users';

const list: UserRecord[] = [
  { name: 'alice', role: 'admin', createdAt: '2026-09-01T08:00:00Z', createdBy: 'shukractl', lastLoginAt: '2026-09-19T09:30:00Z' },
  { name: 'bob', role: 'readonly', createdAt: '2026-09-02T10:15:00Z', createdBy: 'alice', lastLoginAt: '' },
];
const alice: Me = { user: 'alice', role: 'admin', via: 'user' };
const noop = () => {};
const table = (who: Me | null, action: Parameters<typeof UsersTable>[0]['action'] = null, users = list) =>
  renderToStaticMarkup(<UsersTable users={users} who={who} action={action} onRole={noop} onAction={noop} onReset={noop} onRemove={noop} />);

test('every column the contract returns is shown, with the role as a word', () => {
  const h = table(alice);
  for (const c of ['Name', 'Role', 'Created', 'Created by', 'Last sign-in']) expect(h).toContain(`<th>${c}</th>`);
  expect(h).toContain('>Admin</span>');
  expect(h).toContain('>Read-only</span>');
  expect(h).toContain('never');
  expect(h).toContain('shukractl');
});

test('your own row cannot be demoted or removed, and says why', () => {
  const h = table(alice);
  expect(h).toContain('You cannot change your own role.');
  expect(h).toMatch(/aria-label="Role of alice"[^>]*disabled/);
  expect(h).toMatch(/aria-label="Remove alice"[^>]*disabled/);
  expect(h).toMatch(/aria-label="Remove bob"(?![^>]*disabled)/);
  expect(h).toMatch(/aria-label="Role of bob"(?![^>]*disabled)/);
});

test('your own password is changed from the account menu, not reset here', () => {
  const h = table(alice);
  expect(h).toMatch(/aria-label="Reset password of alice"[^>]*disabled/);
  expect(h).toMatch(/aria-label="Reset password of bob"(?![^>]*disabled)/);
  expect(h).toContain('account menu');
});

test('an API key admin can manage every row', () => {
  const h = table({ user: '', role: 'admin', via: 'key' });
  expect(h).not.toContain('You cannot');
});

test('removing asks in the page first', () => {
  const h = table(alice, { name: 'bob', kind: 'remove' });
  expect(h).toContain('Remove <strong>bob</strong>?');
  expect(h).toContain('Keep');
  expect(table(alice)).not.toContain('Keep');
});

test('resetting opens an inline password form with a show button', () => {
  const h = table(alice, { name: 'bob', kind: 'reset' });
  expect(h).toContain('New password for bob');
  expect(h).toContain('aria-pressed="false"');
  expect(h).toContain('type="password"');
});

test('no accounts shows the first-admin hint', () => {
  expect(table(alice, null, [])).toContain('No accounts yet. Create the first admin with shukractl user add, or add one here.');
});

test('a read-only caller gets a plain notice, not the page', () => {
  const h = renderToStaticMarkup(<Users who={{ user: 'bob', role: 'readonly', via: 'user' }} />);
  expect(h).toContain('Admins only');
  expect(h).not.toContain('Add user');
});

test('an admin sees the add form with the rules', () => {
  const h = renderToStaticMarkup(<Users who={alice} />);
  expect(h).toContain('Add user');
  expect(h).toContain('12 to 128 characters');
  expect(h).toContain('<label for="add-name">Name</label>');
});
