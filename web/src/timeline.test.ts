// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { expect, test } from 'vitest';
import {
  buildTimeline,
  clipToWindow,
  clusterMarks,
  clusterName,
  collectMarks,
  KIND_STYLES,
  laneNames,
  memoryNotes,
  parseTs,
  position,
  ticks,
  windowById,
  WINDOWS,
  type Mark,
} from './timeline';

const T0 = Date.UTC(2026, 8, 19, 10, 0, 0);
const iso = (ms: number) => new Date(ms).toISOString();
const mark = (id: string, ts: number, vm = 'a', kind: Mark['kind'] = 'detection'): Mark => ({ id, ts, vm, kind, label: id, detail: '', source: 'events' });

test('time maps to a position, with both window edges inside and anything else out', () => {
  const start = T0;
  const end = T0 + 1000;
  expect(position(start, start, end)).toBe(0);
  expect(position(end, start, end)).toBe(1);
  expect(position(start + 250, start, end)).toBe(0.25);
  expect(position(start - 1, start, end)).toBeNull();
  expect(position(end + 1, start, end)).toBeNull();
  expect(position(NaN, start, end)).toBeNull();
  expect(position(start, start, start)).toBeNull();
});

test('clipping keeps the edges and counts what fell outside', () => {
  const ms = [mark('a', T0 - 1), mark('b', T0), mark('c', T0 + 500), mark('d', T0 + 1000), mark('e', T0 + 1001)];
  const { inside, outside } = clipToWindow(ms, T0, T0 + 1000);
  expect(inside.map((m) => m.id)).toEqual(['b', 'c', 'd']);
  expect(outside).toBe(2);
});

test('an empty window clips to nothing and builds empty lanes, not an error', () => {
  const tl = buildTimeline({ marks: [], known: ['b', 'a'], now: T0, windowMs: 900_000 });
  expect(tl.lanes.map((l) => [l.vm, l.count, l.clusters.length])).toEqual([['a', 0, 0], ['b', 0, 0]]);
  expect(tl.outside).toBe(0);
  expect(clusterMarks([], T0, T0 + 1)).toEqual([]);
});

test('marks far apart stay apart and close ones fold, in time order', () => {
  const w = 1_000_000; // 1000 ms per track unit, gap 24 units = 24000 ms
  const ms = [mark('m2', T0 + 10_000), mark('m0', T0), mark('m1', T0 + 5_000), mark('m3', T0 + 500_000)];
  const cs = clusterMarks(ms, T0, T0 + w);
  expect(cs.map((c) => c.marks.map((m) => m.id))).toEqual([['m0', 'm1', 'm2'], ['m3']]);
  expect(cs[0].id).toBe('c:m0');
  expect(cs[0].kind).toBe('detection');
  expect(cs[0].at).toBeCloseTo(5_000 / w, 6);
});

test('a long run cannot chain into one cluster: the gap is from the first mark', () => {
  const w = 1_000_000;
  const ms = Array.from({ length: 10 }, (_, i) => mark(`m${i}`, T0 + i * 10_000)); // 10 units apart
  const cs = clusterMarks(ms, T0, T0 + w);
  expect(cs.map((c) => c.marks.length)).toEqual([3, 3, 3, 1]);
});

test('equal timestamps fold together and order by id, so the result is stable', () => {
  const a = clusterMarks([mark('m2', T0), mark('m1', T0), mark('m3', T0)], T0, T0 + 1000);
  const b = clusterMarks([mark('m3', T0), mark('m1', T0), mark('m2', T0)], T0, T0 + 1000);
  expect(a).toEqual(b);
  expect(a).toHaveLength(1);
  expect(a[0].marks.map((m) => m.id)).toEqual(['m1', 'm2', 'm3']);
});

test('marks exactly on the window edges are both drawn and clusters stay in 0..1', () => {
  const tl = buildTimeline({ marks: [mark('m0', T0 - 900_000), mark('m1', T0)], known: ['a'], now: T0, windowMs: 900_000 });
  const cs = tl.lanes[0].clusters;
  expect(cs.map((c) => c.at)).toEqual([0, 1]);
});

test('different kinds in one cluster make it mixed, and one kind keeps its own', () => {
  const cs = clusterMarks([mark('m0', T0, 'a', 'oom'), mark('m1', T0 + 1, 'a', 'policy')], T0, T0 + 1_000_000);
  expect(cs[0].kind).toBe('mixed');
  expect(clusterMarks([mark('m0', T0, 'a', 'oom'), mark('m1', T0 + 1, 'a', 'oom')], T0, T0 + 1_000_000)[0].kind).toBe('oom');
});

test('lanes are sorted by name, include VMs only the marks mention, and put the host lane last', () => {
  expect(laneNames(['web', 'api'], [mark('m0', T0, 'zed'), mark('m1', T0, '')])).toEqual(['api', 'web', 'zed', '']);
  expect(laneNames(['web'], [mark('m0', T0, 'web')])).toEqual(['web']);
  expect(laneNames([], [])).toEqual([]);
});

test('a lane order does not change when marks arrive in another order', () => {
  const a = buildTimeline({ marks: [mark('m0', T0, 'b'), mark('m1', T0, 'a')], known: [], now: T0 + 10, windowMs: 1000 });
  const b = buildTimeline({ marks: [mark('m1', T0, 'a'), mark('m0', T0, 'b')], known: [], now: T0 + 10, windowMs: 1000 });
  expect(a.lanes.map((l) => l.vm)).toEqual(b.lanes.map((l) => l.vm));
});

test('a bad timestamp is rejected, never placed at a guessed time', () => {
  expect(parseTs('2026-09-19T10:00:00Z')).toBe(T0);
  expect(parseTs('yesterday')).toBeNull();
  expect(parseTs('')).toBeNull();
  expect(parseTs(undefined)).toBeNull();
  expect(parseTs(42)).toBeNull();
  expect(parseTs('0001-01-01T00:00:00Z')).toBeNull();
  const got = collectMarks({ events: [{ kind: 'oom_kill', ts: 'not a time', vm: { name: 'a' } }, { kind: 'oom_kill', ts: iso(T0), vm: { name: 'a' } }] });
  expect(got.marks).toHaveLength(1);
  expect(got.skipped).toBe(1);
});

test('feeds become the right kinds, and kinds this view does not draw are ignored without being counted', () => {
  const got = collectMarks({
    events: [
      { kind: 'oom_kill', ts: iso(T0), vm: { name: 'a' } },
      { kind: 'reclaim_stall', ts: iso(T0 + 1), vm: { name: 'a' }, latency_ns: 2_500_000 },
      { kind: 'tcp_retransmit', ts: iso(T0 + 2), vm: { name: 'a' }, dst: '10.0.0.1', dport: 80 },
      { kind: 'detection', ts: iso(T0 + 3), vm: { name: 'a' }, rule: 'r', severity: 'HIGH' },
      { kind: 'detection', ts: iso(T0 + 4), vm: { name: 'a' }, rule: 'baseline-forgotten' },
      { kind: 'exec', ts: iso(T0 + 5), vm: { name: 'a' } },
      { kind: 'tcp_connect', ts: 'garbage', vm: { name: 'a' } },
    ],
    isolations: [
      { vm: 'a', applied: true, audit: { ts: iso(T0 + 6), action: 'isolate', result: 'applied', actor: 'ops' } },
      { vm: 'a', applied: false, audit: { ts: iso(T0 + 7), action: 'release', result: 'refused' } },
    ],
    actions: [{ id: 'x', vm: 'a', response: 'r', mode: 'propose', status: 'executed', created: iso(T0 + 8), decided: iso(T0 + 9), released: '0001-01-01T00:00:00Z' }],
    policies: [
      { vm: 'a', mode: 'audit', applied: iso(T0 + 10) },
      { vm: 'b', mode: 'enforce', applied: iso(T0 + 11), op: 'confirm' },
      { vm: 'c', mode: 'off', applied: iso(T0 + 12) },
      { vm: 'd', mode: 'off', applied: '' },
    ],
  });
  expect(got.marks.map((m) => m.kind)).toEqual(['oom', 'reclaim', 'retransmit', 'detection', 'forget', 'isolate', 'release', 'response', 'response', 'policy', 'policy', 'policy']);
  expect(got.marks[3].severity).toBe('high');
  expect(got.marks[1].detail).toContain('2.5 ms');
  expect(got.marks[6].label).toContain('refused');
  expect(got.marks.slice(9).map((m) => m.label)).toEqual(['Policy audit', 'Policy confirmed', 'Policy removed']);
  expect(got.skipped).toBe(0);
});

test('the same event from the log, the detections list and the recorder is one mark', () => {
  const e = { kind: 'detection', ts: iso(T0), vm: { name: 'a' }, rule: 'r', severity: 'low', message: 'm' };
  const got = collectMarks({ events: [e], detections: [e], recorder: [e] });
  expect(got.marks).toHaveLength(1);
  const two = collectMarks({ events: [e, { ...e, message: 'other' }] });
  expect(two.marks).toHaveLength(2);
  expect(two.marks.map((m) => m.id)).toEqual(['m0', 'm1']);
});

test('ticks are round numbers inside the window and few', () => {
  for (const w of WINDOWS) {
    const ts = ticks(T0 - w.ms, T0);
    expect(ts.length).toBeGreaterThan(0);
    expect(ts.length).toBeLessThanOrEqual(7);
    for (const t of ts) {
      expect(t.at).toBeGreaterThanOrEqual(0);
      expect(t.at).toBeLessThanOrEqual(1);
    }
  }
  expect(ticks(5, 5)).toEqual([]);
});

test('windows are 15 min, 1 h, 6 h and 24 h, and an unknown id falls back to 1 h', () => {
  expect(WINDOWS.map((w) => w.ms)).toEqual([900_000, 3_600_000, 21_600_000, 86_400_000]);
  expect(windowById('nope').id).toBe('1h');
});

test('every kind has its own outline and its own name', () => {
  expect(new Set(KIND_STYLES.map((s) => s.path)).size).toBe(KIND_STYLES.length);
  expect(new Set(KIND_STYLES.map((s) => s.name)).size).toBe(KIND_STYLES.length);
  expect(new Set(KIND_STYLES.map((s) => s.shape)).size).toBe(KIND_STYLES.length);
});

test('a cluster is named in words', () => {
  const [one] = clusterMarks([mark('m0', T0, 'a', 'oom')], T0, T0 + 1000);
  expect(clusterName('a', one, 1000)).toMatch(/^a: m0 at /);
  const [many] = clusterMarks([mark('m0', T0, 'a', 'oom'), mark('m1', T0, 'a', 'policy')], T0, T0 + 1000);
  expect(clusterName('', many, 1000)).toContain('Host (no VM named): 2 marks (1 OOM kill, 1 Policy change)');
});

test('the memory counter is reported when it holds OOM kills the event log cannot place', () => {
  const marks = [mark('m0', T0, 'a', 'oom')];
  expect(memoryNotes([{ vm: 'a', oomKills: 1 }], marks)).toEqual([]);
  const n = memoryNotes([{ vm: 'a', oomKills: 3 }, { vm: 'b', oomKills: 0 }], marks);
  expect(n).toHaveLength(1);
  expect(n[0]).toContain('3 OOM kills');
  expect(n[0]).toContain('only 1 has a time');
});
