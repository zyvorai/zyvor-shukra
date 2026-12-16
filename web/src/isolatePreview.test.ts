// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { expect, test } from 'vitest';
import { classify, cidrContains, covered, parseAddr, peerOf, portsText } from './isolatePreview';

test('IPv4 prefixes include their edges and nothing past them', () => {
  expect(cidrContains('10.0.0.0/24', '10.0.0.0')).toBe(true);
  expect(cidrContains('10.0.0.0/24', '10.0.0.255')).toBe(true);
  expect(cidrContains('10.0.0.0/24', '10.0.1.0')).toBe(false);
  expect(cidrContains('10.0.0.0/24', '9.255.255.255')).toBe(false);
  // A prefix that does not end on a byte boundary.
  expect(cidrContains('10.0.0.0/23', '10.0.1.200')).toBe(true);
  expect(cidrContains('10.0.0.0/23', '10.0.2.0')).toBe(false);
  expect(cidrContains('192.168.4.64/26', '192.168.4.127')).toBe(true);
  expect(cidrContains('192.168.4.64/26', '192.168.4.128')).toBe(false);
  // The host bits of the prefix are ignored, as a kernel LPM does.
  expect(cidrContains('10.0.0.77/24', '10.0.0.1')).toBe(true);
});

test('/32, /0 and a bare address', () => {
  expect(cidrContains('10.0.9.4/32', '10.0.9.4')).toBe(true);
  expect(cidrContains('10.0.9.4/32', '10.0.9.5')).toBe(false);
  expect(cidrContains('10.0.9.4', '10.0.9.4')).toBe(true);
  expect(cidrContains('10.0.9.4', '10.0.9.5')).toBe(false);
  expect(cidrContains('0.0.0.0/0', '203.0.113.9')).toBe(true);
  expect(cidrContains('0.0.0.0/0', '2001:db8::1')).toBe(false);
  expect(cidrContains('::/0', '2001:db8::1')).toBe(true);
  expect(cidrContains('::/0', '10.0.0.1')).toBe(false);
  expect(cidrContains('fd99::1', 'fd99::1')).toBe(true);
  expect(cidrContains('fd99::1/128', 'fd99::2')).toBe(false);
});

test('IPv6 prefixes and spellings', () => {
  expect(cidrContains('2001:db8::/32', '2001:db8:ffff::1')).toBe(true);
  expect(cidrContains('2001:db8::/32', '2001:db9::1')).toBe(false);
  expect(cidrContains('2001:db8::/33', '2001:db8:8000::1')).toBe(false);
  expect(cidrContains('2001:db8::/33', '2001:db8:7fff::1')).toBe(true);
  expect(cidrContains('2001:db8::/32', '2001:0DB8:0:0:0:0:0:5')).toBe(true);
  expect(cidrContains('fe80::/10', 'febf::1')).toBe(true);
  expect(cidrContains('fe80::/10', 'fec0::1')).toBe(false);
  expect(parseAddr('::')?.bytes).toEqual(new Array(16).fill(0));
  expect(parseAddr('1::')?.bytes[0]).toBe(0);
  expect(parseAddr('1::')?.bytes[1]).toBe(1);
});

test('IPv4-mapped IPv6 is read as IPv4 on both sides', () => {
  expect(cidrContains('10.0.0.0/24', '::ffff:10.0.0.5')).toBe(true);
  expect(cidrContains('10.0.0.0/24', '::ffff:a00:5')).toBe(true);
  expect(cidrContains('10.0.0.0/24', '::ffff:10.0.1.5')).toBe(false);
  expect(cidrContains('::ffff:10.0.0.0/120', '10.0.0.5')).toBe(true);
  expect(cidrContains('::ffff:10.0.0.0/120', '10.0.1.5')).toBe(false);
  expect(cidrContains('::ffff:10.0.0.5', '10.0.0.5')).toBe(true);
  // A mapped prefix shorter than the mapping itself is not understood, so it covers nothing.
  expect(cidrContains('::ffff:10.0.0.0/64', '10.0.0.5')).toBe(false);
  // A plain IPv6 address that only looks close is not mapped.
  expect(cidrContains('10.0.0.0/8', '::10.0.0.5')).toBe(false);
});

test('malformed input is never covered', () => {
  const bad = ['', '/24', '10.0.0.0/', '10.0.0.0/33', '10.0.0.0/-1', '10.0.0.0/24/8', '10.0.0/24', '10.0.0.256/24', '10.0.0.0/ab', 'banana', '::/129', '1:2:3::4::5/64', '10.0.0.0/24 junk', '010.0.0.0/8'];
  for (const c of bad) expect(cidrContains(c, '10.0.0.1')).toBe(false);
  for (const c of bad) expect(cidrContains(c, '::1')).toBe(false);
  for (const a of ['', 'banana', '10.0.0', '10.0.0.1.5', '10.0.0.999', '1:2:3', ':::', 'fe80::1%eth0', '10.0.0.1/24']) {
    expect(cidrContains('0.0.0.0/0', a)).toBe(false);
    expect(cidrContains('::/0', a)).toBe(false);
  }
});

test('an empty allow list covers nothing', () => {
  expect(covered([], '10.0.0.1')).toBe(false);
  expect(covered(['junk', ''], '10.0.0.1')).toBe(false);
  expect(covered(['junk', '10.0.0.0/8'], '10.0.0.1')).toBe(true);
});

const guest = (kind: string, ts: string, fields: Record<string, unknown>, vm = 'web') => ({ kind, ts, vm: { name: vm }, guest_attributed: true, ...fields });

test('destinations split into would be cut and would keep working, with counts', () => {
  const events = [
    guest('guest_connect', '1', { src: '10.0.0.31', dst: '10.0.4.12', dport: 5432 }),
    guest('guest_connect', '2', { src: '10.0.0.31', dst: '10.0.4.12', dport: 443 }),
    guest('guest_tls', '3', { src: '10.0.0.31', dst: '10.0.4.12', dport: 443, sni: 'ledger.example' }),
    guest('guest_connect', '4', { src: '10.0.0.31', dst: '185.1.2.3', dport: 443 }),
    guest('guest_dns', '5', { src: '10.0.0.31', dst: '10.0.0.2', dport: 53, dns_name: 'a.example' }),
    guest('guest_inbound', '6', { src: '10.0.9.4', dst: '10.0.0.31', dport: 22 }),
  ];
  const p = classify(events, ['10.0.0.0/24', '10.0.9.4'], 'web');
  expect(p.cut.map((g) => [g.addr, g.count])).toEqual([['10.0.4.12', 3], ['185.1.2.3', 1]]);
  expect(p.cut[0].ports).toEqual([443, 5432]);
  expect(p.cut[0].names).toEqual(['ledger.example']);
  expect(p.cut[0].last).toBe('3');
  // An inbound packet is judged by its source, not by the VM's own address.
  expect(p.kept.map((g) => g.addr).sort()).toEqual(['10.0.0.2', '10.0.9.4']);
  expect(p.cutEvents).toBe(4);
  expect(p.keptEvents).toBe(2);
  expect(peerOf(events[5])).toBe('10.0.9.4');
});

test('with no allow list everything would be cut', () => {
  const p = classify([guest('guest_connect', '1', { dst: '10.0.0.2', dport: 53 }), guest('guest_connect', '2', { dst: '2001:db8::1', dport: 443 })], []);
  expect(p.kept).toEqual([]);
  expect(p.cut).toHaveLength(2);
});

test('an event that repeats exactly counts once, and a different port does not', () => {
  const e = guest('guest_connect', '1', { src: '10.0.0.31', dst: '8.8.8.8', dport: 53 });
  const p = classify([e, { ...e }, { ...e, dport: 443 }], []);
  expect(p.cut[0].count).toBe(2);
  expect(p.ignored).toBe(0);
});

test('host process events, the VMM own connects and unreadable peers are left out and counted', () => {
  const events = [
    { kind: 'tcp_connect', ts: '1', vm: { name: 'web' }, guest_attributed: false, dst: '10.0.4.12', dport: 6443 },
    { kind: 'guest_connect', ts: '2', dst: '9.9.9.9', dport: 443 },
    { kind: 'guest_connect', ts: '3', vm: { name: 'other' }, guest_attributed: true, dst: '9.9.9.9', dport: 443 },
    guest('guest_connect', '4', { dst: undefined }),
    guest('detection', '5', { dst: '1.1.1.1' }),
    guest('guest_connect', '6', { dst: 'not-an-address', dport: 80 }),
  ];
  const p = classify(events, ['0.0.0.0/0'], 'web');
  expect(p.ignored).toBe(5);
  // A peer that cannot be read is listed as cut, never as kept.
  expect(p.kept).toEqual([]);
  expect(p.cut.map((g) => g.addr)).toEqual(['not-an-address']);
  expect(classify([], ['10.0.0.0/8'])).toEqual({ cut: [], kept: [], cutEvents: 0, keptEvents: 0, ignored: 0 });
});

test('addresses that differ only in spelling are one destination', () => {
  const p = classify([guest('guest_connect', '1', { dst: '2001:DB8::1' }), guest('guest_connect', '2', { dst: '2001:db8::1' })], []);
  expect(p.cut).toHaveLength(1);
  expect(p.cut[0].count).toBe(2);
});

test('ports are cut to a short line with what is left out', () => {
  expect(portsText([])).toBe('');
  expect(portsText([22, 80])).toBe('22, 80');
  expect(portsText([1, 2, 3, 4, 5, 6])).toBe('1, 2, 3, 4 and 2 more');
});
