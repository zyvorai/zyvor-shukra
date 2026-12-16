// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { expect, test } from 'vitest';
import { baselineIndex, buildEdges, buildGraph, classify, clip, countUnattached, edgeWidth, filterEdges, layoutGraph, MAX_WIDTH, MIN_WIDTH, MORE_KEY, prefixOf, registrable, type Ev } from './depmap';

const g = (vm: string, kind: string, extra: Ev): Ev => ({ kind, vm: { name: vm }, attribution: 'guest-tap', guest_attributed: true, ...extra });
const host = (vm: string, dst: string, dport = 443): Ev => ({ kind: 'tcp_connect', vm: { name: vm }, attribution: 'qemu-process', guest_attributed: false, dst, dport });

test('IPv4 groups by /24 and IPv6 by /64, as the baseline does', () => {
  expect(prefixOf('10.0.4.12')).toBe('10.0.4.0/24');
  expect(prefixOf('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
  expect(prefixOf('2001:db8::1')).toBe('2001:db8::/64');
  expect(prefixOf('fe80::1%eth0')).toBe('fe80::/64');
  expect(prefixOf('::ffff:10.1.2.3')).toBe('10.1.2.0/24');
  expect(prefixOf('not-an-address')).toBe('');
  expect(prefixOf('999.1.1.1')).toBe('');
});

test('a DNS name groups by its registrable suffix', () => {
  expect(registrable('ledger.internal.example')).toBe('internal.example');
  expect(registrable('WWW.API.Example.com.')).toBe('example.com');
  expect(registrable('shop.example.co.uk')).toBe('example.co.uk');
  expect(registrable('1.2.3.4.in-addr.arpa')).toBe('in-addr.arpa');
  expect(registrable('printer')).toBe('printer');
});

test('an event with no usable destination lands in the unknown group', () => {
  expect(classify(g('a', 'guest_connect', { dst: 'nope', dport: 1 }))?.group.key).toBe('unknown');
  expect(classify(g('a', 'guest_connect', { dport: 1 }))?.group.key).toBe('unknown');
  expect(classify(g('a', 'guest_dns', { dns_name: '' }))).toBeNull();
});

test('lookups and hellos group by name, connects by network, inbound and host-less events are not edges', () => {
  expect(classify(g('a', 'guest_dns', { dns_name: 'x.example.com', dst: '10.0.0.2', dport: 53 }))?.group.label).toBe('example.com');
  expect(classify(g('a', 'guest_tls', { sni: 'x.example.com', dst: '1.2.3.4', dport: 443 }))?.group.label).toBe('example.com');
  expect(classify(g('a', 'guest_tls', { dst: '1.2.3.4', dport: 443 }))?.group.label).toBe('1.2.3.0/24');
  expect(classify(g('a', 'guest_inbound', { dst: '10.0.0.1', src: '10.9.9.9', dport: 22 }))).toBeNull();
  expect(classify({ kind: 'tcp_connect', dst: '1.2.3.4' })).toBeNull();
  expect(classify(host('a', '1.2.3.4'))?.guest).toBe(false);
});

test('only a tap event that says guest_attributed is drawn as the guest', () => {
  expect(classify(g('a', 'guest_connect', { dst: '1.2.3.4' }))?.guest).toBe(true);
  expect(classify(g('a', 'guest_connect', { dst: '1.2.3.4', guest_attributed: false }))?.guest).toBe(false);
  expect(classify({ ...host('a', '1.2.3.4'), guest_attributed: true })?.guest).toBe(false);
});

test('edges count connects, lookups, drops and ports per VM, group and source', () => {
  const edges = buildEdges([
    g('a', 'guest_connect', { dst: '10.0.4.1', dport: 5432 }),
    g('a', 'guest_connect', { dst: '10.0.4.9', dport: 5432, blocked: true }),
    g('a', 'guest_flow', { dst: '10.0.4.9', dport: 443 }),
    g('a', 'guest_dns', { dns_name: 'db.internal.example', dst: '10.0.0.2', dport: 53 }),
    host('a', '10.0.4.77', 6443),
    g('b', 'guest_connect', { dst: '10.0.4.1', dport: 80 }),
  ]);
  const guest = edges.find((e) => e.vm === 'a' && e.guest && e.group.label === '10.0.4.0/24');
  expect(guest).toMatchObject({ count: 3, connects: 3, lookups: 0, blocked: 1, ports: [443, 5432] });
  const dns = edges.find((e) => e.group.label === 'internal.example');
  expect(dns).toMatchObject({ count: 1, lookups: 1, connects: 0, ports: [] });
  const vmm = edges.find((e) => e.vm === 'a' && !e.guest);
  expect(vmm).toMatchObject({ count: 1, ports: [6443], status: 'unknown' });
  expect(edges).toHaveLength(4);
});

test('an edge is new only when the VM has a baseline that lacks it, and never for the VMM', () => {
  const events = [g('a', 'guest_connect', { dst: '10.0.4.1' }), g('a', 'guest_connect', { dst: '185.1.2.3' }), g('a', 'guest_dns', { dns_name: 'x.evil.test' }), g('a', 'guest_dns', { dns_name: 'x.internal.example' }), host('a', '185.1.2.3')];
  const base = baselineIndex([
    { kind: 'destination', item: '10.0.4.0/24' },
    { kind: 'dns-suffix', item: 'internal.example' },
    { kind: 'inbound-peer', item: '10.0.0.7' },
  ]);
  const by = (edges: ReturnType<typeof buildEdges>, label: string, guest = true) => edges.find((e) => e.group.label === label && e.guest === guest)?.status;
  const edges = buildEdges(events, { a: base });
  expect(by(edges, '10.0.4.0/24')).toBe('known');
  expect(by(edges, '185.1.2.0/24')).toBe('new');
  expect(by(edges, 'evil.test')).toBe('new');
  expect(by(edges, 'internal.example')).toBe('known');
  expect(by(edges, '185.1.2.0/24', false)).toBe('unknown');
  // No baseline, or one that has learned nothing yet: nothing to compare with, so nothing is called new.
  expect(buildEdges(events).every((e) => e.status === 'unknown')).toBe(true);
  expect(buildEdges(events, { a: baselineIndex([]) }).every((e) => e.status === 'unknown')).toBe(true);
});

test('the new-only filter and the VM focus narrow the edges', () => {
  const edges = buildEdges([g('a', 'guest_connect', { dst: '10.0.4.1' }), g('a', 'guest_connect', { dst: '9.9.9.9' }), g('b', 'guest_connect', { dst: '9.9.9.9' })], {
    a: baselineIndex([{ kind: 'destination', item: '10.0.4.0/24' }]),
    b: baselineIndex([{ kind: 'destination', item: '10.0.4.0/24' }]),
  });
  expect(filterEdges(edges, { vm: '', newOnly: false })).toHaveLength(3);
  expect(filterEdges(edges, { vm: 'a', newOnly: false })).toHaveLength(2);
  expect(filterEdges(edges, { vm: '', newOnly: true }).map((e) => e.vm)).toEqual(['a', 'b']);
  expect(filterEdges(edges, { vm: 'a', newOnly: true })).toHaveLength(1);
});

test('thickness grows with the count on a log scale and stays within bounds', () => {
  expect(edgeWidth(0, 100)).toBe(MIN_WIDTH);
  expect(edgeWidth(5, 0)).toBe(MIN_WIDTH);
  expect(edgeWidth(100, 100)).toBe(MAX_WIDTH);
  expect(edgeWidth(500, 100)).toBe(MAX_WIDTH);
  const [a, b, c] = [edgeWidth(1, 1000), edgeWidth(10, 1000), edgeWidth(1000, 1000)];
  expect(a).toBeLessThan(b);
  expect(b).toBeLessThan(c);
  expect(a).toBeGreaterThan(MIN_WIDTH);
});

function many(n: number): Ev[] {
  return Array.from({ length: n }, (_, i) => g('a', 'guest_connect', { dst: `10.${i}.0.1`, dport: 443 }));
}

test('the node cap folds the rest into one "+N more" node and keeps new and dropped groups', () => {
  const events = [...many(10), g('a', 'guest_connect', { dst: '10.3.0.2', blocked: true }), g('a', 'guest_connect', { dst: '10.3.0.3' }), g('a', 'guest_connect', { dst: '10.3.0.4' })];
  const edges = buildEdges(events);
  const graph = buildGraph(edges, ['a'], 4);
  expect(graph.groups).toHaveLength(4);
  expect(graph.hidden).toBe(7);
  const more = graph.groups.find((x) => x.key === MORE_KEY);
  expect(more?.label).toBe('+7 more');
  expect(more?.count).toBe(7);
  expect(graph.groups.some((x) => x.label === '10.3.0.0/24')).toBe(true);
  expect(graph.edges.filter((e) => e.group.key === MORE_KEY)).toHaveLength(1);
  expect(graph.edges.reduce((s, e) => s + e.count, 0)).toBe(13);
  expect(buildGraph(edges, ['a'], 50).hidden).toBe(0);
});

test('quiet VMs still get a node, and the VM list is sorted', () => {
  const graph = buildGraph(buildEdges([g('b', 'guest_connect', { dst: '1.1.1.1' })]), ['quiet', 'b']);
  expect(graph.vms).toEqual(['b', 'quiet']);
});

test('the layout is the same for the same input and puts every edge between two nodes', () => {
  const events = [...many(5), host('a', '10.1.0.9'), g('b', 'guest_dns', { dns_name: 'x.example.com' })];
  const make = () => layoutGraph(buildGraph(buildEdges(events), ['a', 'b']));
  expect(make()).toEqual(make());
  const l = make();
  expect(l.edges).toHaveLength(7);
  expect(l.vms.every((p) => p.x < l.groups[0].x)).toBe(true);
  expect(new Set(l.edges.map((e) => e.d)).size).toBe(l.edges.length);
  expect(l.height).toBeGreaterThan(0);
  // The guest edge and the host edge between the same pair are not drawn on top of each other.
  const pair = buildGraph(buildEdges([g('a', 'guest_connect', { dst: '10.1.0.1' }), host('a', '10.1.0.2')]), ['a']);
  const d = layoutGraph(pair).edges.map((e) => e.d);
  expect(new Set(d).size).toBe(2);
});

test('empty input gives an empty but valid layout', () => {
  const graph = buildGraph(buildEdges([]), []);
  expect(graph).toEqual({ vms: [], groups: [], edges: [], hidden: 0 });
  const l = layoutGraph(graph);
  expect(l.edges).toEqual([]);
  expect(l.height).toBeGreaterThan(0);
  expect(countUnattached([{ kind: 'tcp_connect', dst: '1.2.3.4' }, host('a', '1.2.3.4')])).toBe(1);
});

test('long labels are clipped', () => {
  expect(clip('short', 10)).toBe('short');
  expect(clip('a-very-long-label-indeed', 10)).toBe('a-very-...');
});
