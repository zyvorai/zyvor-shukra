// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { baselineIndex, type Ev } from '../depmap';
import DepMap, { DepMapGraph } from './DepMap';

const g = (vm: string, kind: string, extra: Ev): Ev => ({ kind, vm: { name: vm }, guest_attributed: true, ...extra });
const events: Ev[] = [
  g('api-01', 'guest_connect', { dst: '10.0.4.12', dport: 5432 }),
  g('api-01', 'guest_connect', { dst: '185.1.2.3', dport: 443, blocked: true }),
  { kind: 'tcp_connect', vm: { name: 'api-01' }, guest_attributed: false, dst: '10.0.4.20', dport: 6443 },
];
const base = { 'api-01': baselineIndex([{ kind: 'destination', item: '10.0.4.0/24' }]) };
const render = (over: Partial<Parameters<typeof DepMapGraph>[0]> = {}) =>
  renderToStaticMarkup(<DepMapGraph events={events} vmNames={['api-01', 'idle-01']} baselines={base} focus="" newOnly={false} onFocus={() => {}} {...over} />);

test('the page states that dashed lines are the VMM and not the guest', () => {
  const html = renderToStaticMarkup(<DepMap />);
  expect(html).toContain('QEMU process');
  expect(html).toContain('not the guest');
  expect(html).toContain('guest_attributed is false');
});

test('host edges are dashed and labelled as the VMM, guest edges are solid', () => {
  const html = render();
  expect(html).toContain('dm-edge is-guest');
  expect(html).toContain('dm-edge is-host');
  expect(html).toContain("QEMU process (the VMM&#x27;s own, not the guest)");
  expect(html).toContain('Not applicable to the VMM');
});

test('new and dropped edges carry text markers, not only colour', () => {
  const html = render();
  expect(html).toContain('NEW DROP');
  expect(html).toContain('New to its baseline');
  expect(html).toContain('In its baseline');
});

test('the table lists every edge for screen readers', () => {
  const html = render();
  expect(html).toContain('<caption');
  expect((html.match(/<tr>/g) ?? []).length).toBe(1 + 3);
  expect(html).toContain('10.0.4.0/24');
  expect(html).toContain('185.1.2.0/24');
});

test('VM nodes are keyboard buttons and a focused VM says how to leave', () => {
  expect(render()).toContain('role="button"');
  expect(render()).toContain('aria-label="Focus api-01"');
  expect(render({ focus: 'api-01' })).toContain('Show all VMs again');
});

test('new-only with nothing new, and no events at all, say so', () => {
  expect(render({ newOnly: true, baselines: { 'api-01': baselineIndex([{ kind: 'destination', item: '10.0.4.0/24' }, { kind: 'destination', item: '185.1.2.0/24' }]) }, vmNames: [] , events: events.slice(0, 2) })).toContain('No new edges');
  expect(render({ events: [], vmNames: [] })).toContain('No connections seen yet');
});

test('the node cap is announced', () => {
  const html = render({ maxGroups: 2, events: [...events, g('api-01', 'guest_connect', { dst: '172.16.0.5', dport: 22 })] });
  expect(html).toContain('+2 more');
  expect(html).toContain('2 more destination groups');
});
