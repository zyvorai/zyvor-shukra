// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { buildMatrix } from '../matrix';
import { gauges } from '../pressure';
import ContentionMatrix from './ContentionMatrix';
import { PressureStrip } from './Pressure';

test('the strip names its level in words, not only in colour', () => {
  const html = renderToStaticMarkup(<PressureStrip gauges={gauges({ sched: { onCpuNs: 100, vcpuPreemptedNs: 900 } })} />);
  expect(html).toContain('Pressure: severe pressure');
  expect(html).toContain('severe pressure</span>');
  expect(html).toContain('90%');
});

test('an unmeasured VM says not measured and shows a dash, never a number', () => {
  const html = renderToStaticMarkup(<PressureStrip gauges={gauges({})} />);
  expect(html).toContain('Pressure: not measured');
  expect(html).toContain('<b>—</b>');
  const shown = html.replace(/<[^>]+>/g, ' '); // only what a person reads, not attributes or styles
  expect(shown).not.toMatch(/\d/);
});

test('the grid shows each VM that waited, who took the CPU, and nothing when no one lost any', () => {
  const m = buildMatrix(
    [{ vm: 'api', preemptedNs: 100_000_000, byOtherVmsNs: 80_000_000, bySelfNs: 0, byHostNs: 20_000_000 }],
    [{ victim: 'api', culprit: 'db', preemptedNs: 80_000_000, share: 0.8 }],
  );
  const html = renderToStaticMarkup(<ContentionMatrix matrix={m} open={() => {}} />);
  expect(html).toContain('VM that waited');
  expect(html).toContain('db took 80 ms from api: 80% of what it lost');
  expect(html).toContain('db took 80% of it');
  expect(html).toContain('its own threads took nothing from api');
  expect(renderToStaticMarkup(<ContentionMatrix matrix={buildMatrix([], [])} />)).toBe('');
});
