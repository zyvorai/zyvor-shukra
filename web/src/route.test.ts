// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { expect, test } from 'vitest';
import { buildHash, hashParams, parseRoute } from './route';
import { nextThemePref, parseThemePref, resolveTheme } from './theme';

const known = ['overview', 'vms', 'explain', 'vm'];

test('an unknown or missing page opens the overview', () => {
  expect(parseRoute('', known)).toEqual({ page: 'overview', vm: '' });
  expect(parseRoute('#page=nope', known).page).toBe('overview');
  expect(parseRoute('#page=explain', known)).toEqual({ page: 'explain', vm: '' });
});

test('a VM page needs a name, and the name survives a round trip with odd characters', () => {
  expect(parseRoute('#page=vm', known).page).toBe('overview');
  const h = buildHash('vm', 'db & web/01');
  expect(parseRoute('#' + h, known)).toEqual({ page: 'vm', vm: 'db & web/01' });
  expect(buildHash('explain', 'ignored')).toBe('page=explain');
});

test('dark is the default and anything unknown falls back to it', () => {
  expect(parseThemePref(null)).toBe('dark');
  expect(parseThemePref('purple')).toBe('dark');
  expect(parseThemePref('light')).toBe('light');
  expect(parseThemePref('system')).toBe('system');
});

test('system follows the OS and the other two do not', () => {
  expect(resolveTheme('system', true)).toBe('dark');
  expect(resolveTheme('system', false)).toBe('light');
  expect(resolveTheme('dark', false)).toBe('dark');
  expect(resolveTheme('light', true)).toBe('light');
  expect(nextThemePref('dark')).toBe('light');
  expect(nextThemePref('system')).toBe('dark');
});

test('extra page state rides along in the hash and does not change which page opens', () => {
  const extra = new URLSearchParams([['verdict', 'dropped'], ['page', 'evil'], ['name', 'evil']]);
  const h = buildHash('connections', '', extra);
  expect(h).toBe('page=connections&verdict=dropped');
  expect(parseRoute('#' + h, [...known, 'connections'])).toEqual({ page: 'connections', vm: '' });
  expect(hashParams('#' + h).getAll('verdict')).toEqual(['dropped']);
  expect(buildHash('explain')).toBe('page=explain');
});
