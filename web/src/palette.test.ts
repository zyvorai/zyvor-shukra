// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { expect, test } from 'vitest';
import { filterItems, GO_KEYS, isTypingTarget, moveIndex, scoreItem, type PaletteItem } from './palette';

const items: PaletteItem[] = [
  { id: 'page:vms', group: 'Pages', label: 'Virtual machines', hint: 'VM identity from the host' },
  { id: 'page:block', group: 'Pages', label: 'Block', hint: 'Service time and queue time', keywords: 'disk io latency' },
  { id: 'page:explain', group: 'Pages', label: 'Explain', hint: 'Why this VM looks slow' },
  { id: 'vm:api-01', group: 'Virtual machines', label: 'api-01', hint: 'libvirt' },
  { id: 'act:theme', group: 'Actions', label: 'Switch theme', keywords: 'dark light system appearance' },
];

test('an empty query keeps the order and everything matches', () => {
  expect(filterItems(items, '').map((i) => i.id)).toEqual(items.map((i) => i.id));
});

test('a label that starts with the query beats a hint match', () => {
  const ids = filterItems(items, 'ex').map((i) => i.id);
  expect(ids[0]).toBe('page:explain');
});

test('every word must match, in the label, hint or keywords', () => {
  expect(filterItems(items, 'disk').map((i) => i.id)).toEqual(['page:block']);
  expect(filterItems(items, 'service queue').map((i) => i.id)).toEqual(['page:block']);
  expect(filterItems(items, 'service nothing')).toEqual([]);
});

test('a word that starts a later word of the label ranks above a mid-word hit', () => {
  const vm = scoreItem(items[0], 'machines');
  const mid = scoreItem(items[0], 'chines');
  expect(vm).toBeGreaterThan(mid);
});

test('matching ignores case and a VM name is found by a fragment', () => {
  expect(filterItems(items, 'API').map((i) => i.id)).toEqual(['vm:api-01']);
  expect(filterItems(items, '01').map((i) => i.id)).toContain('vm:api-01');
});

test('the highlight wraps at both ends and survives an empty list', () => {
  expect(moveIndex(0, -1, 4)).toBe(3);
  expect(moveIndex(3, 1, 4)).toBe(0);
  expect(moveIndex(2, 1, 4)).toBe(3);
  expect(moveIndex(5, 1, 0)).toBe(0);
});

test('go keys only name pages that exist in the console', () => {
  const pages = ['overview', 'vms', 'recorder', 'explain', 'kvm', 'sched', 'contention', 'advice', 'block', 'memory', 'programs', 'connections', 'drops', 'detections', 'actions', 'policy', 'isolate', 'health', 'live', 'baselines', 'compare', 'map', 'timeline', 'users'];
  for (const p of Object.values(GO_KEYS)) expect(pages).toContain(p);
  expect(new Set(Object.keys(GO_KEYS)).size).toBe(Object.keys(GO_KEYS).length);
});

test('shortcuts stay out of the way while typing', () => {
  const el = (tagName: string, isContentEditable = false) => ({ tagName, isContentEditable }) as unknown as EventTarget;
  expect(isTypingTarget(null)).toBe(false);
  expect(isTypingTarget(el('INPUT'))).toBe(true);
  expect(isTypingTarget(el('SELECT'))).toBe(true);
  expect(isTypingTarget(el('DIV', true))).toBe(true);
  expect(isTypingTarget(el('BUTTON'))).toBe(false);
});
