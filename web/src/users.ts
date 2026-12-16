// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/** Pure helpers for user accounts: types, the contract's rules, and wording. No network, no React. */

export type Role = 'admin' | 'readonly';
export type AuthMethods = { available: boolean; password: boolean; bootstrap: boolean };
export type LoginResult = { token: string; user: string; role: Role; expiresAt: string };
/** Who is signed in. For an API key, user is empty and via is "key". */
export type Me = { user: string; role: Role; via: 'user' | 'key'; expiresAt?: string };
export type UserRecord = { name: string; role: Role; createdAt: string; createdBy: string; lastLoginAt: string };

/** An error from the daemon, with its plain-words message and, for a 429, how long to wait. */
export class ApiError extends Error {
  status: number;
  retryAfterSeconds?: number;
  constructor(status: number, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

// The contract's rules. Keep these in step with the daemon.
export const NAME_RE = /^[a-z][a-z0-9._-]{0,31}$/;
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;
export const ROLES: Role[] = ['admin', 'readonly'];

export const PASSWORD_RULES = `A password is ${PASSWORD_MIN} to ${PASSWORD_MAX} characters.`;
export const NAME_RULES = 'A name starts with a lowercase letter, then lowercase letters, digits, dots, dashes or underscores. Up to 32 characters.';

export function roleLabel(role: Role): string {
  return role === 'admin' ? 'Admin' : 'Read-only';
}

export type NewUserErrors = { name?: string; password?: string; role?: string };

/** Why a password is not acceptable, or '' when it is. Counts characters, not bytes. */
export function passwordProblem(password: string): string {
  const n = [...password].length;
  if (n < PASSWORD_MIN) return `The password needs at least ${PASSWORD_MIN} characters. This one has ${n}.`;
  if (n > PASSWORD_MAX) return `The password can be at most ${PASSWORD_MAX} characters. This one has ${n}.`;
  return '';
}

/** Checks a new account against the contract. An empty object means it is fine to send. */
export function validateNewUser(v: { name: string; password: string; role: string }): NewUserErrors {
  const out: NewUserErrors = {};
  if (!NAME_RE.test(v.name)) out.name = v.name === '' ? 'Enter a name.' : NAME_RULES;
  const p = passwordProblem(v.password);
  if (p) out.password = p;
  if (!ROLES.includes(v.role as Role)) out.role = 'Pick admin or read-only.';
  return out;
}

export type PasswordChangeErrors = { current?: string; next?: string; confirm?: string };

/** Checks the change-password form. An empty object means it is fine to send. */
export function validatePasswordChange(v: { current: string; next: string; confirm: string }): PasswordChangeErrors {
  const out: PasswordChangeErrors = {};
  if (v.current === '') out.current = 'Enter your current password.';
  const p = passwordProblem(v.next);
  if (p) out.next = p;
  else if (v.next === v.current) out.next = 'The new password must differ from the current one.';
  if (v.confirm !== v.next) out.confirm = 'The two new passwords do not match.';
  return out;
}

/** How long to wait after a 429, in plain words. */
export function retryWaitText(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return 'Too many attempts. Try again in a little while.';
  const s = Math.ceil(seconds);
  if (s < 60) return `Too many attempts. Try again in ${s} second${s === 1 ? '' : 's'}.`;
  const m = Math.ceil(s / 60);
  return `Too many attempts. Try again in ${m} minute${m === 1 ? '' : 's'}.`;
}

/** The text to show for a failed call: the daemon's own words, with a wait time for a 429. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.status === 429 ? retryWaitText(e.retryAfterSeconds) : e.message;
  if (e instanceof Error) return e.message === 'unauthorized' ? 'The daemon rejected the credentials.' : e.message;
  return String(e);
}

export function isAdmin(who: Me | null): boolean {
  return who?.role === 'admin';
}

/** Only a person has a password. An API key has none to change. */
export function canChangePassword(who: Me | null): boolean {
  return who?.via === 'user';
}

/** Pages only an admin may open. The daemon enforces this too. */
export const ADMIN_PAGES: string[] = ['users'];

export function canSee(page: string, who: Me | null): boolean {
  return !ADMIN_PAGES.includes(page) || isAdmin(who);
}

/** The letter shown on the account button, or '' for an API key (which shows a key icon). */
export function accountInitial(who: Me | null): string {
  if (!who || who.via !== 'user' || who.user === '') return '';
  return [...who.user][0].toUpperCase();
}

/** Who the account button says is signed in. */
export function accountName(who: Me | null): string {
  if (!who) return 'Account';
  return who.via === 'user' ? who.user : who.role === 'admin' ? 'Admin API key' : 'Read-only API key';
}

/** The text shown when a session ends and the person must sign in again. */
export const SESSION_ENDED = 'Your session ended. Sign in again.';

/** Why a control on a user's own row is off, or '' when it is allowed. */
export function selfBlockReason(row: string, who: Me | null, action: 'role' | 'remove' | 'reset'): string {
  if (!who || who.via !== 'user' || who.user !== row) return '';
  if (action === 'reset') return 'Change your own password from the account menu, which asks for the current one.';
  return action === 'role' ? 'You cannot change your own role.' : 'You cannot remove your own account.';
}

/** A time from the daemon as a short local date and time, or a dash when there is none. */
export function whenText(iso: string): string {
  if (!iso) return 'never';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  return new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
