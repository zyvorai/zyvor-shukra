// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import VMDetail, { roleCounts, rowFor, rowVM } from './VMDetail';

test('a row names its VM whether the daemon sends a string or an object', () => {
  expect(rowVM({ vm: 'api-01' })).toBe('api-01');
  expect(rowVM({ vm: { name: 'redis-01', runtime: 'qemu' } })).toBe('redis-01');
  expect(rowVM({ vm: 7 })).toBe('');
  expect(rowVM({})).toBe('');
});

test('the row for one VM is found among many, and missing is undefined', () => {
  const rows = [{ vm: 'a', exits: 1 }, { vm: { name: 'b' }, exits: 2 }];
  expect(rowFor(rows, 'b')?.exits).toBe(2);
  expect(rowFor(rows, 'c')).toBeUndefined();
  expect(rowFor(undefined, 'a')).toBeUndefined();
});

test('thread roles are counted and an unknown role is ignored', () => {
  expect(roleCounts([{ role: 'vcpu' }, { role: 'vcpu' }, { role: 'iothread' }, { role: 'mystery' }])).toEqual({ vcpu: 2, iothread: 1, vhost: 0, other: 0 });
  expect(roleCounts(undefined)).toEqual({ vcpu: 0, iothread: 0, vhost: 0, other: 0 });
});

test('the page renders before any data arrives, with the VM name and no invented numbers', () => {
  const html = renderToStaticMarkup(<VMDetail name="api-01" go={() => {}} />);
  expect(html).toContain('api-01');
  expect(html).toContain('Virtual machines');
  expect(html).toContain('No finding in the last minute');
});
