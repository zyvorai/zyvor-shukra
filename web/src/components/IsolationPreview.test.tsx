// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { classify } from '../isolatePreview';
import IsolationPreview from './IsolationPreview';

const ev = (dst: string, ts: string) => ({ kind: 'guest_connect', ts, vm: { name: 'web' }, guest_attributed: true, dst, dport: 443 });
const allow = ['10.0.0.0/24'];
const stops = 'It stays isolated if the daemon stops or crashes.';

test('the preview lists what would be cut and what would keep working, and states its limits', () => {
  const preview = classify([ev('10.0.0.2', '1'), ev('185.1.2.3', '2'), ev('185.1.2.3', '3')], allow, 'web');
  const html = renderToStaticMarkup(<IsolationPreview vm="web" taps={['tap7']} allow={allow} preview={preview} enforced whenDaemonStops={stops} />);
  expect(html).toContain('Would be cut');
  expect(html).toContain('Would keep working');
  expect(html).toContain('185.1.2.3');
  expect(html).toContain('2 events');
  expect(html).toContain('10.0.0.2');
  expect(html).toContain('ARP and IPv6 neighbour discovery always pass');
  expect(html).toContain('tap7');
  expect(html).toContain(stops);
  expect(html).toContain('not from a live packet capture');
  expect(html).not.toContain('<button');
});

test('an empty allow list is called out, and an unattached daemon is said so', () => {
  const preview = classify([ev('10.0.0.2', '1')], [], 'web');
  const html = renderToStaticMarkup(<IsolationPreview vm="web" taps={[]} allow={[]} preview={preview} enforced={false} whenDaemonStops="" />);
  expect(html).toContain('every destination below would be cut');
  expect(html).toContain('Enforcement is not attached');
  expect(html).toContain('no tap for this VM');
  expect(html).not.toContain('If the daemon stops');
});

test('a long list is cut with a count, and no traffic is said plainly', () => {
  const many = Array.from({ length: 11 }, (_, i) => ev(`203.0.113.${i + 1}`, String(i)));
  const html = renderToStaticMarkup(<IsolationPreview vm="web" taps={['t']} allow={allow} preview={classify(many, allow, 'web')} enforced whenDaemonStops="" />);
  expect(html).toContain('and 3 more');
  const none = renderToStaticMarkup(<IsolationPreview vm="web" taps={['t']} allow={allow} preview={classify([], allow, 'web')} enforced whenDaemonStops="" />);
  expect(none).toContain('No recent traffic');
  expect(renderToStaticMarkup(<IsolationPreview vm="web" taps={[]} allow={allow} preview={null} enforced whenDaemonStops="" />)).toContain('Reading recent events');
});
