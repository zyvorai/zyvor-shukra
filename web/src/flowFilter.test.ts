// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { expect, test } from 'vitest';
import { NO_VM, type Ev } from './eventView';
import { applyFilters, chipsFor, directionOf, EMPTY_FILTER, eventKey, fromQuery, isActive, toggle, toQuery, verdictOf } from './flowFilter';
import { buildHash, hashParams } from './route';

const tap = { attribution: 'guest-tap', iface: 'tap0', proto: 'tcp', guest_attributed: true };
const ok: Ev = { ...tap, seq: 1, kind: 'guest_connect', vm: { name: 'web-01' }, dst: '203.0.113.9', dport: 443 };
const drop: Ev = { ...tap, seq: 2, kind: 'guest_connect', vm: { name: 'web-01' }, dst: '198.51.100.7', dport: 22, blocked: true, policy: 'enforce' };
const audit: Ev = { ...tap, seq: 3, kind: 'guest_flow', proto: 'udp', vm: { name: 'db-01' }, dst: '192.0.2.5', dport: 53, policy: 'audit' };
const inbound: Ev = { ...tap, seq: 4, kind: 'guest_inbound', vm: { name: 'db-01' }, src: '10.0.0.9', dst: '10.0.0.2', dport: 5432 };
const host: Ev = { seq: 5, kind: 'tcp_connect', vm: {}, dst: '10.43.0.1', dport: 443, attribution: 'unattributed' };
const all = [ok, drop, audit, inbound, host];

test('verdict and direction come only from fields the daemon sends', () => {
  expect(verdictOf(ok)).toBe('allowed');
  expect(verdictOf(drop)).toBe('dropped');
  expect(verdictOf(audit)).toBe('audit');
  expect(verdictOf(host)).toBeUndefined();
  expect(directionOf(ok)).toBe('from-guest');
  expect(directionOf(inbound)).toBe('to-guest');
  expect(directionOf(host)).toBeUndefined();
});

test('values in one group are alternatives, and groups and the search must all hold', () => {
  expect(applyFilters(all, { ...EMPTY_FILTER, verdict: ['allowed', 'dropped'] })).toEqual([ok, drop, inbound]);
  expect(applyFilters(all, { ...EMPTY_FILTER, verdict: ['allowed', 'dropped'], vm: ['web-01'] })).toEqual([ok, drop]);
  expect(applyFilters(all, { ...EMPTY_FILTER, verdict: ['allowed'], vm: ['web-01'], q: '443' })).toEqual([ok]);
  expect(applyFilters(all, { ...EMPTY_FILTER, dir: ['to-guest'], proto: ['udp'] })).toEqual([]);
  expect(applyFilters(all, { ...EMPTY_FILTER, vm: ['db-01', NO_VM] })).toEqual([audit, inbound, host]);
  expect(applyFilters(all, EMPTY_FILTER)).toEqual(all);
});

test('a verdict filter never matches events that carry no verdict', () => {
  expect(applyFilters([host], { ...EMPTY_FILTER, verdict: ['allowed'] })).toEqual([]);
});

test('chips are built from the data, with counts, and none are invented', () => {
  const chips = chipsFor([host]);
  expect(chips.map((c) => c.group)).toEqual(['vm']);
  expect(chips[0]).toMatchObject({ value: NO_VM, label: 'host processes', count: 1 });
  expect(chipsFor([])).toEqual([]);
  const withAll = chipsFor(all);
  expect(withAll.filter((c) => c.group === 'verdict').map((c) => [c.value, c.count])).toEqual([['allowed', 2], ['dropped', 1], ['audit', 1]]);
  expect(withAll.filter((c) => c.group === 'dir').map((c) => [c.value, c.count])).toEqual([['from-guest', 3], ['to-guest', 1]]);
  expect(withAll.filter((c) => c.group === 'proto').map((c) => [c.value, c.count])).toEqual([['tcp', 3], ['udp', 1]]);
  const noAudit = chipsFor([ok, drop]);
  expect(noAudit.some((c) => c.value === 'audit')).toBe(false);
});

test('a chosen value that the data lacks stays listed with a count of 0 so it can be switched off', () => {
  const chips = chipsFor([ok], { ...EMPTY_FILTER, verdict: ['audit'] });
  expect(chips.find((c) => c.value === 'audit')).toMatchObject({ count: 0, on: true });
});

test('toggle adds and removes a value without touching the other groups', () => {
  const a = toggle(EMPTY_FILTER, 'proto', 'udp');
  expect(a.proto).toEqual(['udp']);
  expect(toggle(a, 'proto', 'udp')).toEqual(EMPTY_FILTER);
  expect(isActive(a)).toBe(true);
  expect(isActive(EMPTY_FILTER)).toBe(false);
});

test('the filter survives a trip through the URL hash, including odd characters', () => {
  const f = { verdict: ['dropped', 'audit'] as const, dir: ['to-guest'] as const, proto: ['tcp'], vm: ['db & web/01', 'a,b=c#d', NO_VM], q: 'x y&z=1%2F é' };
  const hash = '#' + buildHash('connections', '', toQuery({ ...f, verdict: [...f.verdict], dir: [...f.dir] }));
  expect(hash.startsWith('#page=connections&')).toBe(true);
  expect(fromQuery(hashParams(hash))).toEqual({ ...f, verdict: [...f.verdict], dir: [...f.dir] });
  expect(fromQuery(hashParams('#page=connections'))).toEqual(EMPTY_FILTER);
  expect(toQuery(EMPTY_FILTER).toString()).toBe('');
});

test('unknown verdict and direction values in a hand-edited URL are ignored', () => {
  const f = fromQuery(new URLSearchParams('verdict=bogus&verdict=allowed&verdict=allowed&dir=up&proto=&vm='));
  expect(f).toEqual({ ...EMPTY_FILTER, verdict: ['allowed'] });
});

test('an event is keyed by its sequence number, else by its content', () => {
  expect(eventKey(ok)).toBe('seq:1');
  expect(eventKey({ kind: 'x' })).toBe('{"kind":"x"}');
});
