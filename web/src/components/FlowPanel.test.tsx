// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { EMPTY_FILTER, chipsFor } from '../flowFilter';
import FlowFilterBar from './FlowFilterBar';
import FlowPanel, { fieldsOf } from './FlowPanel';

const ev = { zeta: 'last', ts: '2026-09-20T03:00:02Z', kind: 'guest_connect', vm: { name: 'web-01' }, dst: '203.0.113.9', dport: 443, blocked: true, gone: undefined, nothing: null };

test('the panel lists every field the event has, usual ones first, and none it lacks', () => {
  expect(fieldsOf(ev).map(([k]) => k)).toEqual(['ts', 'kind', 'vm', 'dst', 'dport', 'blocked', 'zeta']);
  const out = renderToStaticMarkup(<FlowPanel event={ev} onClose={() => {}} />);
  expect(out).toContain('<dt>dport</dt><dd>443</dd>');
  expect(out).toContain('<dt>blocked</dt><dd>yes</dd>');
  expect(out).toContain('{&quot;name&quot;:&quot;web-01&quot;}');
  expect(out).not.toContain('<dt>gone</dt>');
  expect(out).toContain('aria-label="Close event details"');
});

test('the filter bar shows chips only for values in the data, as pressed buttons with counts', () => {
  const events = [{ kind: 'guest_connect', vm: { name: 'web-01' }, attribution: 'guest-tap', proto: 'tcp' }];
  const f = { ...EMPTY_FILTER, proto: ['tcp'] };
  const out = renderToStaticMarkup(<FlowFilterBar chips={chipsFor(events, f)} filter={f} onChange={() => {}} matching={1} total={1} />);
  expect(out).toContain('aria-pressed="true"');
  expect(out).toContain('allowed');
  expect(out).not.toContain('dropped');
  expect(out).not.toContain('Protocol</span><button type="button" class="flow-chip"');
  expect(out).toContain('Clear filters');
  expect(out).toContain('1 events');
});

test('with no filter there is no clear button, and the count says how many match', () => {
  const out = renderToStaticMarkup(<FlowFilterBar chips={[]} filter={EMPTY_FILTER} onChange={() => {}} matching={2} total={9} />);
  expect(out).not.toContain('Clear filters');
  expect(out).toContain('2 of 9 events match');
});
