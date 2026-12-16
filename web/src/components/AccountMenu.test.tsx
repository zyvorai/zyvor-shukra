// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import AccountMenu from './AccountMenu';
import type { Me } from '../users';

const html = (who: Me | null, open = false) => renderToStaticMarkup(<AccountMenu who={who} onChangePassword={() => {}} onLogout={() => {}} initialOpen={open} />);
const alice: Me = { user: 'alice', role: 'admin', via: 'user' };
const key: Me = { user: '', role: 'readonly', via: 'key' };

test('the button is named, shows the initial and starts closed', () => {
  const h = html(alice);
  expect(h).toContain('aria-label="Account: alice, Admin"');
  expect(h).toContain('aria-haspopup="menu"');
  expect(h).toContain('aria-expanded="false"');
  expect(h).toContain('>A</span>');
  expect(h).not.toContain('role="menu"');
});

test('an open menu names the person and offers both actions', () => {
  const h = html(alice, true);
  expect(h).toContain('aria-expanded="true"');
  expect(h).toContain('<strong>alice</strong>');
  expect(h).toContain('Change password');
  expect(h).toContain('Sign out');
});

test('an API key has a key icon and no password to change', () => {
  const h = html(key, true);
  expect(h).toContain('aria-label="Account: Read-only API key, Read-only"');
  expect(h).not.toContain('Change password');
  expect(h).toContain('Signed in with an API key');
  expect(h).toContain('Sign out');
  expect(h).toContain('<circle');
});
