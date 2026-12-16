// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import Login, { SignInHelp } from './Login';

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

const on = { available: true, password: true, bootstrap: false };
const pw = renderToStaticMarkup(<Login onLogin={() => {}} initialMethods={on} />);

test('with accounts, the form asks for a username and a password and can switch to a token', () => {
  expect(pw.match(/<h1/g)?.length).toBe(1);
  expect(pw).toContain('<label for="login-username">Username</label>');
  expect(pw).toContain('<label for="login-password">Password</label>');
  expect(pw).toContain('Use an API token instead');
  expect(pw).toMatch(/<button[^>]*class="login-go"[^>]*disabled/);
  const tok = renderToStaticMarkup(<Login onLogin={() => {}} initialMethods={on} initialMode="token" />);
  expect(tok).toContain('Sign in with a username');
  expect(tok).toContain('id="login-token"');
});

test('without accounts there is no switch, and a first-run note says how to create one', () => {
  const none = renderToStaticMarkup(<Login onLogin={() => {}} initialMethods={{ available: true, password: false, bootstrap: true }} />);
  expect(none).not.toContain('Use an API token instead');
  expect(none).toContain('id="login-token"');
  expect(none).toContain('No accounts yet. Create the first admin with <code>shukractl user add</code>.');
  expect(pw).not.toContain('No accounts yet');
});

test('a real daemon gets the real help, with no secret in it', () => {
  const h = renderToStaticMarkup(<SignInHelp sample={false} />);
  expect(h).toContain('<summary>Need help signing in?</summary>');
  expect(h).toContain('There is no default admin password.');
  expect(h).toContain('shukractl user add &lt;name&gt; --role admin');
  expect(h).toContain('SHUKRA_API_KEY');
  expect(h).toContain('~/.shukra/api-key');
  expect(h).not.toContain('shukra</code>');
});

test('a sample build shows the published sample sign-in', () => {
  const h = renderToStaticMarkup(<SignInHelp sample />);
  expect(h).toContain('<code>admin</code>');
  expect(h).toContain('<code>viewer</code>');
  expect(h).toContain('<code>shukra</code>');
  expect(h).not.toContain('SHUKRA_API_KEY');
});
