// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import Baselines from './Baselines';
import Health from './Health';
import Live from './Live';

test('health renders before the daemon answers and claims nothing yet', () => {
  const html = renderToStaticMarkup(<Health />);
  expect(html).toContain('Checking');
  expect(html).not.toContain('Everything this build checks is fine');
});

test('the live feed renders empty and says it is connecting, not that it is live', () => {
  const html = renderToStaticMarkup(<Live />);
  expect(html).toContain('Connecting');
  expect(html).toContain('0 shown');
});

test('baselines render before any data without inventing a VM list', () => {
  const html = renderToStaticMarkup(<Baselines />);
  expect(html).toContain('0 VMs with a baseline');
  expect(html).not.toContain('Baselines are off');
});

test('the health banner announces changes politely', () => {
  expect(renderToStaticMarkup(<Health />)).toContain('aria-live="polite"');
});

test('the live feed filter buttons only exist with kinds, and the state is a status region', () => {
  const html = renderToStaticMarkup(<Live />);
  expect(html).toContain('role="status"');
  expect(html).not.toContain('aria-pressed');
});
