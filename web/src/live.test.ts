// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { expect, test } from 'vitest';
import { learningLabel, itemsOfKind, kindLabel, totalLearned } from './baselineView';
import { counts, HEADLINE, normalize, reportText, sortChecks, worstOf, type Check } from './healthView';
import { backoffMs, parseSSE, pushBounded } from './sse';

test('whole messages are split from a half-read tail, and keepalives are dropped', () => {
  const a = parseSSE('id: 4\nevent: event\ndata: {"seq":4}\n\n: keepalive\n\nid: 5\nevent: ev');
  expect(a.messages).toEqual([{ id: '4', event: 'event', data: '{"seq":4}' }]);
  expect(a.rest).toBe('id: 5\nevent: ev');
  const b = parseSSE(a.rest + 'ent\ndata: {"seq":5}\n\n');
  expect(b.messages[0]).toEqual({ id: '5', event: 'event', data: '{"seq":5}' });
  expect(b.rest).toBe('');
});

test('CRLF line ends and multi-line data are read', () => {
  const r = parseSSE('event: event\r\ndata: a\r\ndata: b\r\n\r\n');
  expect(r.messages).toEqual([{ id: '', event: 'event', data: 'a\nb' }]);
});

test('a message with no data is not a message', () => {
  expect(parseSSE('id: 1\nevent: event\n\n').messages).toEqual([]);
});

test('the feed keeps the newest and drops the oldest', () => {
  expect(pushBounded([3, 2, 1], [4, 5], 4)).toEqual([5, 4, 3, 2]);
  expect(pushBounded([], [1], 3)).toEqual([1]);
});

test('reconnects back off and stop growing at fifteen seconds', () => {
  expect([0, 1, 2, 3, 10].map(backoffMs)).toEqual([1000, 2000, 4000, 8000, 15000]);
  expect(backoffMs(-5)).toBe(1000);
});

const checks: Check[] = [
  { id: 'a', status: 'ok', title: 'A' },
  { id: 'b', status: 'warn', title: 'B', detail: 'why', fix: 'do this' },
  { id: 'c', status: 'mystery', title: 'C' },
  { id: 'd', status: 'info', title: 'D' },
];

test('an unknown status is a warning, and the worst one wins', () => {
  expect(normalize('mystery')).toBe('warn');
  expect(worstOf(checks)).toBe('warn');
  expect(worstOf([])).toBe('ok');
  expect(worstOf([...checks, { id: 'e', status: 'fail', title: 'E' }])).toBe('fail');
  expect(HEADLINE.fail).toMatch(/broken/);
});

test('checks sort worst first and keep their own order within a status', () => {
  expect(sortChecks(checks).map((c) => c.id)).toEqual(['b', 'c', 'd', 'a']);
  expect(counts(checks)).toEqual({ fail: 0, warn: 2, info: 1, ok: 1 });
});

test('the report names the worst status, each check and its fix', () => {
  const t = reportText(checks);
  expect(t.split('\n')[0]).toContain('warn (0 fail, 2 warn, 1 info, 1 ok)');
  expect(t).toContain('[warn] B');
  expect(t).toContain('fix: do this');
});

test('learning time reads as words, and a finished baseline says what that means', () => {
  const now = new Date('2026-09-19T00:00:00Z');
  expect(learningLabel({ learning: false, learnUntil: '' }, now)).toMatch(/first sightings/);
  expect(learningLabel({ learning: true, learnUntil: '2026-09-19T02:30:00Z' }, now)).toBe('Learning, 2 h 30 min more');
  expect(learningLabel({ learning: true, learnUntil: '2026-09-19T00:20:00Z' }, now)).toBe('Learning, 20 min more');
  expect(learningLabel({ learning: true, learnUntil: '2026-09-25T00:00:00Z' }, now)).toBe('Learning, 6 more days');
  expect(learningLabel({ learning: true, learnUntil: '2026-09-18T00:00:00Z' }, now)).toMatch(/finishing/);
});

test('learned items group by kind, newest first, and kinds have plain names', () => {
  const items = [
    { kind: 'destination', item: '10.0.0.0/24', first: 'a', last: '2026-09-19T01:00:00Z' },
    { kind: 'dns-suffix', item: 'example.com', first: 'a', last: '2026-09-19T02:00:00Z' },
    { kind: 'destination', item: '10.9.0.0/24', first: 'a', last: '2026-09-19T03:00:00Z' },
  ];
  expect(itemsOfKind(items, 'destination').map((i) => i.item)).toEqual(['10.9.0.0/24', '10.0.0.0/24']);
  expect(kindLabel('inbound-peer')).toBe('Who connects in');
  expect(kindLabel('new-kind')).toBe('new kind');
  expect(totalLearned({ counts: [{ kind: 'a', count: 2 }, { kind: 'b', count: 5 }] })).toBe(7);
  expect(totalLearned({})).toBe(0);
});
