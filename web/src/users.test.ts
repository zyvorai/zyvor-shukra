// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { expect, test } from 'vitest';
import { ApiError, accountInitial, accountName, canChangePassword, canSee, errorText, isAdmin, retryWaitText, selfBlockReason, validateNewUser, validatePasswordChange, whenText, type Me } from './users';

const good = { name: 'alice', password: 'correct horse battery', role: 'admin' };
const alice: Me = { user: 'alice', role: 'admin', via: 'user' };
const key: Me = { user: '', role: 'admin', via: 'key' };
const viewer: Me = { user: 'vic', role: 'readonly', via: 'user' };

test('a valid new user passes', () => {
  expect(validateNewUser(good)).toEqual({});
});

test('names follow the contract', () => {
  for (const bad of ['', 'Alice', '1abc', 'a b', '-x', 'a'.repeat(33)]) expect(validateNewUser({ ...good, name: bad }).name).toBeTruthy();
  for (const ok of ['a', 'a.b_c-d9', 'a'.repeat(32)]) expect(validateNewUser({ ...good, name: ok }).name).toBeUndefined();
});

test('passwords are 12 to 128 characters, counted as characters', () => {
  expect(validateNewUser({ ...good, password: 'a'.repeat(11) }).password).toContain('at least 12');
  expect(validateNewUser({ ...good, password: 'a'.repeat(12) }).password).toBeUndefined();
  expect(validateNewUser({ ...good, password: 'a'.repeat(128) }).password).toBeUndefined();
  expect(validateNewUser({ ...good, password: 'a'.repeat(129) }).password).toContain('at most 128');
  expect(validateNewUser({ ...good, password: '😀'.repeat(12) }).password).toBeUndefined();
});

test('only the two roles are accepted', () => {
  expect(validateNewUser({ ...good, role: 'root' }).role).toBeTruthy();
  expect(validateNewUser({ ...good, role: 'readonly' }).role).toBeUndefined();
});

test('the change form checks length, difference and confirmation', () => {
  const ok = { current: 'old password here', next: 'brand new password', confirm: 'brand new password' };
  expect(validatePasswordChange(ok)).toEqual({});
  expect(validatePasswordChange({ ...ok, current: '' }).current).toBeTruthy();
  expect(validatePasswordChange({ ...ok, next: 'short', confirm: 'short' }).next).toBeTruthy();
  expect(validatePasswordChange({ ...ok, confirm: 'other' }).confirm).toBeTruthy();
  expect(validatePasswordChange({ ...ok, next: ok.current, confirm: ok.current }).next).toContain('differ');
});

test('the wait time is worded in seconds or minutes', () => {
  expect(retryWaitText(1)).toBe('Too many attempts. Try again in 1 second.');
  expect(retryWaitText(45)).toBe('Too many attempts. Try again in 45 seconds.');
  expect(retryWaitText(60)).toBe('Too many attempts. Try again in 1 minute.');
  expect(retryWaitText(61)).toBe('Too many attempts. Try again in 2 minutes.');
  expect(retryWaitText(300)).toBe('Too many attempts. Try again in 5 minutes.');
  expect(retryWaitText(undefined)).toContain('a little while');
  expect(retryWaitText(0)).toContain('a little while');
});

test('error text keeps the daemon words, and rewrites a 429', () => {
  expect(errorText(new ApiError(401, 'invalid username or password'))).toBe('invalid username or password');
  expect(errorText(new ApiError(429, 'too many attempts, try again later', 120))).toContain('2 minutes');
  expect(errorText(new Error('boom'))).toBe('boom');
});

test('roles decide what is shown', () => {
  expect(isAdmin(alice)).toBe(true);
  expect(isAdmin(viewer)).toBe(false);
  expect(isAdmin(null)).toBe(false);
  expect(canSee('users', viewer)).toBe(false);
  expect(canSee('users', key)).toBe(true);
  expect(canSee('health', viewer)).toBe(true);
  expect(canChangePassword(alice)).toBe(true);
  expect(canChangePassword(key)).toBe(false);
});

test('the account button shows an initial for a person, nothing for a key', () => {
  expect(accountInitial(alice)).toBe('A');
  expect(accountInitial(key)).toBe('');
  expect(accountName(alice)).toBe('alice');
  expect(accountName(key)).toBe('Admin API key');
});

test('you cannot change or remove yourself, but you can others', () => {
  expect(selfBlockReason('alice', alice, 'role')).toContain('own role');
  expect(selfBlockReason('alice', alice, 'remove')).toContain('own account');
  expect(selfBlockReason('alice', alice, 'reset')).toContain('account menu');
  expect(selfBlockReason('bob', alice, 'reset')).toBe('');
  expect(selfBlockReason('bob', alice, 'remove')).toBe('');
  expect(selfBlockReason('alice', key, 'remove')).toBe('');
});

test('an empty sign-in time reads as never', () => {
  expect(whenText('')).toBe('never');
  expect(whenText('not a date')).toBe('not a date');
});
