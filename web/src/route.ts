// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/** The console keeps its place in the URL hash: #page=explain, or #page=vm&name=api-01. */
export type Route = { page: string; vm: string };

export function parseRoute(hash: string, known: readonly string[]): Route {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const page = q.get('page') ?? '';
  const vm = q.get('name') ?? '';
  if (page === 'vm' && vm !== '' && known.includes('vm')) return { page: 'vm', vm };
  return { page: known.includes(page) && page !== 'vm' ? page : 'overview', vm: '' };
}

export function buildHash(page: string, vm = '', extra?: URLSearchParams): string {
  const q = new URLSearchParams({ page });
  if (page === 'vm' && vm !== '') q.set('name', vm);
  // Page-specific state (the connection filters). Keys that route itself owns are never overwritten.
  if (extra) extra.forEach((v, k) => k !== 'page' && k !== 'name' && q.append(k, v));
  return q.toString();
}

/** Every parameter in the hash, for a page that keeps its own state there. */
export function hashParams(hash: string): URLSearchParams {
  return new URLSearchParams(hash.replace(/^#/, ''));
}
