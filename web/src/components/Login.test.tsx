// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import Login from './Login';

const html = (error?: string) => renderToStaticMarkup(<Login onLogin={() => {}} initialError={error} />);

test('one heading, and the token field has a real label', () => {
  const h = html();
  expect(h.match(/<h1/g)?.length).toBe(1);
  expect(h).toContain('Sign in to Shukra.');
  expect(h).toContain('<label for="login-token">API token</label>');
  expect(h).toContain('id="login-token"');
  expect(h).toContain('type="password"');
});

test('the submit button is named, and disabled until there is a token', () => {
  const h = html();
  expect(h).toContain('aria-label="Continue"');
  expect(h).toMatch(/<button[^>]*class="login-go"[^>]*disabled/);
});

test('an error is announced and tied to the field', () => {
  const h = html('The API token was rejected.');
  expect(h).toContain('role="alert"');
  expect(h).toContain('The API token was rejected.');
  expect(h).toContain('aria-invalid="true"');
  expect(h).toContain('aria-describedby="login-error"');
  expect(html()).not.toContain('aria-invalid');
});

test('it says where the token lives, truthfully', () => {
  expect(html()).toContain('stays in this tab');
});
