// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { diffReadings, readMoment, type IncidentBody } from '../compare';
import { compareIncident } from '../fixtures_compare';
import Compare from './Compare';

test('the compare page renders its controls before anything is loaded and claims no change', () => {
  const html = renderToStaticMarkup(<Compare />);
  expect(html).toContain('Moment A');
  expect(html).toContain('stored snapshots');
  expect(html).not.toContain('moved, biggest first');
});

test('the fixture moments diff to a ranked list, and a very old one has no data', () => {
  const now = Date.parse('2026-09-19T09:42:10Z');
  const at = (minAgo: number) => new Date(now - minAgo * 60_000).toISOString();
  const a = readMoment(compareIncident('api-01', at(60), now) as IncidentBody);
  const b = readMoment(compareIncident('api-01', at(1), now) as IncidentBody);
  expect(a.ok && b.ok).toBe(true);
  const d = diffReadings(a.readings, b.readings);
  expect(d.moved.length).toBeGreaterThan(3);
  expect(d.moved.some((r) => r.key === 'preempted' && r.direction === 'new')).toBe(true);
  expect(readMoment(compareIncident('api-01', at(60 * 20), now) as IncidentBody).ok).toBe(false);
});
