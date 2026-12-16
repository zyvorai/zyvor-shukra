// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import Timeline from '../pages/Timeline';
import { buildTimeline, clusterMarks, type Mark } from '../timeline';
import TimelineChart, { Detail, Legend } from './TimelineChart';

const T0 = Date.UTC(2026, 8, 19, 10, 0, 0);
const m = (id: string, ts: number, vm: string, kind: Mark['kind']): Mark => ({ id, ts, vm, kind, label: `label ${id}`, detail: `detail ${id}`, source: 'events' });

test('every lane has an accessible name, an empty lane says so, and marks are buttons with names', () => {
  const tl = buildTimeline({ marks: [m('m0', T0 - 60_000, 'api-01', 'oom')], known: ['api-01', 'idle-01'], now: T0, windowMs: 900_000 });
  const html = renderToStaticMarkup(<TimelineChart timeline={tl} selected="" onSelect={() => {}} />);
  expect(html).toContain('aria-label="api-01: 1 mark in this window"');
  expect(html).toContain('aria-label="idle-01: 0 marks in this window"');
  expect(html).toContain('Nothing in this window');
  expect(html).toContain('<button type="button"');
  expect(html).toContain('aria-label="api-01: label m0 at');
  expect(html).toContain('aria-pressed="false"');
  expect(html.indexOf('api-01')).toBeLessThan(html.indexOf('idle-01'));
});

test('a folded cluster shows its count, and the chosen one is pressed', () => {
  const tl = buildTimeline({ marks: [m('m0', T0 - 1000, 'a', 'oom'), m('m1', T0 - 900, 'a', 'policy')], known: [], now: T0, windowMs: 900_000 });
  const id = tl.lanes[0].clusters[0].id;
  const html = renderToStaticMarkup(<TimelineChart timeline={tl} selected={id} onSelect={() => {}} />);
  expect(html).toContain('<b class="tl-count">2</b>');
  expect(html).toContain('aria-pressed="true"');
});

test('the legend gives every shape a word', () => {
  const html = renderToStaticMarkup(<Legend />);
  for (const w of ['Detection', 'OOM kill', 'Reclaim stall', 'Isolation', 'Release', 'Response action', 'Policy change', 'Baseline forgotten', 'TCP retransmit']) expect(html).toContain(w);
  expect(html).toContain('(triangle up)');
});

test('detail links to the VM page and the Flight recorder, and says so when no VM is named', () => {
  const [c] = clusterMarks([m('m0', T0, 'api-01', 'oom')], T0 - 10, T0 + 10);
  const html = renderToStaticMarkup(<Detail cluster={c} vm="api-01" spanMs={900_000} />);
  expect(html).toContain('href="#page=vm&amp;name=api-01"');
  expect(html).toContain('href="#page=recorder"');
  expect(html).toContain('detail m0');
  const host = renderToStaticMarkup(<Detail cluster={c} vm="" spanMs={900_000} />);
  expect(host).toContain('No VM is named');
  expect(host).not.toContain('page=vm');
  expect(renderToStaticMarkup(<Detail cluster={null} vm="" spanMs={1} />)).toContain('Choose a mark');
});

test('the page renders before the daemon answers with the window picker and no invented marks', () => {
  const html = renderToStaticMarkup(<Timeline />);
  for (const w of ['Last 15 min', 'Last 1 h', 'Last 6 h', 'Last 24 h']) expect(html).toContain(w);
  expect(html).toContain('0 marks');
  expect(html).toContain('No virtual machines and no marks yet');
  expect(html).toContain('Packet drops are counters');
});
