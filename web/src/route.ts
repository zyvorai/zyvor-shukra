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

export function buildHash(page: string, vm = ''): string {
  const q = new URLSearchParams({ page });
  if (page === 'vm' && vm !== '') q.set('name', vm);
  return q.toString();
}
