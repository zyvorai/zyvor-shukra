// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/** One thing the command palette can do. run is looked up by the component. */
export type PaletteItem = {
  id: string;
  group: 'Pages' | 'Virtual machines' | 'Actions';
  label: string;
  hint?: string;
  keywords?: string;
};

/**
 * Scores an item for a query, or returns -1 when it does not match. Every word of the query must
 * appear in the label, hint or keywords. A label that starts with the query ranks first, then a
 * match at the start of a word, then anywhere.
 */
export function scoreItem(item: PaletteItem, query: string): number {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 0;
  const label = item.label.toLowerCase();
  const rest = `${item.hint ?? ''} ${item.keywords ?? ''}`.toLowerCase();
  let total = 0;
  for (const w of words) {
    if (label.startsWith(w)) total += 100;
    else if (label.split(/[\s\-_/.]+/).some((t) => t.startsWith(w))) total += 60;
    else if (label.includes(w)) total += 30;
    else if (rest.includes(w)) total += 10;
    else return -1;
  }
  return total;
}

/** Items that match, best first. An empty query keeps the original order. */
export function filterItems(items: PaletteItem[], query: string, limit = 40): PaletteItem[] {
  if (query.trim() === '') return items.slice(0, limit);
  return items
    .map((item, i) => ({ item, i, s: scoreItem(item, query) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.item);
}

/** Moves the highlighted row by delta, wrapping at both ends. */
export function moveIndex(index: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return (((index + delta) % count) + count) % count;
}

/** "g then a letter" jumps to a page. Kept short on purpose: these are the pages used most. */
export const GO_KEYS: Record<string, string> = {
  o: 'overview',
  v: 'vms',
  e: 'explain',
  r: 'recorder',
  k: 'kvm',
  s: 'sched',
  c: 'contention',
  b: 'block',
  m: 'memory',
  p: 'programs',
  n: 'connections',
  d: 'detections',
  a: 'actions',
  i: 'isolate',
  h: 'health',
  l: 'live',
  u: 'baselines',
  x: 'compare', // Compare two moments (x: a cross-section of two times; c and o are taken)
  w: 'map', // dependency map: m is taken by memory
  t: 'timeline', // incident timeline
  y: 'users', // user accounts (u is taken by baselines)
};

/** True when the key event came from somewhere the operator is typing, so a shortcut must stay out of the way. */
export function isTypingTarget(el: EventTarget | null): boolean {
  if (el === null) return false;
  const { tagName, isContentEditable } = el as { tagName?: string; isContentEditable?: boolean };
  return tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT' || isContentEditable === true;
}
