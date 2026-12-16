// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { expect, test } from 'vitest';
import {
  defaultA,
  diffReadings,
  EVENT_CAP,
  eventCounts,
  findingChanges,
  formatDelta,
  formatValue,
  parseDuration,
  readEvidence,
  readMoment,
  sentenceFor,
  toLocalInput,
  type IncidentBody,
  type Reading,
} from './compare';

const r = (key: string, value: number, unit: Reading['unit'] = 'count', floor = 3): Reading => ({ key, label: key, unit, value, floor });

test('durations parse in the daemon\'s own units', () => {
  expect(parseDuration('33.6 ms')).toBeCloseTo(33.6e6);
  expect(parseDuration('1.5 s')).toBe(1.5e9);
  expect(parseDuration('12 µs')).toBe(12e3);
  expect(parseDuration('7 ns')).toBe(7);
  expect(parseDuration('soon')).toBeNull();
});

test('values and changes are written with units', () => {
  expect(formatValue(33.6e6, 'ns')).toBe('33.6 ms');
  expect(formatValue(2.5e9, 'ns')).toBe('2.5 s');
  expect(formatValue(1204, 'count')).toBe('1,204');
  expect(formatValue(28, 'percent')).toBe('28%');
  expect(formatDelta(210e6, 'ns')).toBe('+210 ms');
  expect(formatDelta(-4, 'count')).toBe('-4');
  expect(formatDelta(12, 'percent')).toBe('+12 points');
  expect(formatDelta(0, 'count')).toBe('no change');
});

test('evidence text is read into numbers, and taps are summed', () => {
  const rs = readEvidence([
    { cause: 'cpu_preempted', evidence: ['The vCPU threads were runnable but off a host CPU for 240 ms over 31 preemptions, 28% of the time they wanted to run.'] },
    { cause: 'storage_latency', evidence: ['Block write p99 is up to 33.6 ms (slowest 28 ms) across 940 requests.'] },
    { cause: 'guest_traffic_dropped', evidence: ['100 packets were dropped on tap tap7 by something other than Shukra (Shukra dropped 0). Mostly X.', '50 packets were dropped on tap tap8 by something other than Shukra (Shukra dropped 0).'] },
  ]);
  const by = Object.fromEntries(rs.map((x) => [x.key, x.value]));
  expect(by.preempted).toBe(240e6);
  expect(by.preemptions).toBe(31);
  expect(by['preempt-share']).toBe(28);
  expect(by['block-p99']).toBeCloseTo(33.6e6);
  expect(by['block-requests']).toBe(940);
  expect(by['other-drops']).toBe(150);
});

test('evidence in a wording we do not know is ignored, not guessed', () => {
  expect(readEvidence([{ evidence: ['Block write p99 got a bit slow'] }])).toEqual([]);
});

test('events are counted by kind and detections are left to their own metric', () => {
  const rs = eventCounts([{ kind: 'tcp_connect' }, { kind: 'tcp_connect' }, { kind: 'detection' }, {}]);
  expect(rs).toHaveLength(1);
  expect(rs[0]).toMatchObject({ key: 'event:tcp_connect', value: 2 });
});

const body = (over: Partial<IncidentBody> = {}): IncidentBody => ({
  explain: { window: '15m0s', resolution: '5m0s snapshots', findings: [{ cause: 'storage_latency', confidence: 'high', evidence: ['Block write p99 is up to 60 ms (slowest 90 ms) across 100 requests.'] }] },
  events: [{ kind: 'tcp_connect' }],
  detections: [{}],
  ...over,
});

test('a moment with no stored history says why and holds no numbers', () => {
  const m = readMoment({ explain: { window: 'none', findings: [{ cause: 'no_history', summary: 'No snapshot is stored.' }] } });
  expect(m.ok).toBe(false);
  expect(m.why).toBe('No snapshot is stored.');
  expect(m.readings).toEqual([]);
  expect(readMoment(null).ok).toBe(false);
});

test('an empty recorder is not read as zero events', () => {
  const m = readMoment(body({ events: [] }));
  expect(m.ok).toBe(true);
  expect(m.readings.some((x) => x.key.startsWith('event:'))).toBe(false);
  expect(m.notes.join(' ')).toContain('not the same as zero');
  expect(m.readings.find((x) => x.key === 'detections')?.value).toBe(1);
});

test('a full event list is flagged as a lower bound', () => {
  const m = readMoment(body({ events: Array.from({ length: EVENT_CAP }, () => ({ kind: 'exit' })) }));
  expect(m.notes.join(' ')).toContain('lower bounds');
});

test('the biggest relative move ranks first', () => {
  const d = diffReadings([r('a', 10), r('b', 100)], [r('a', 40), r('b', 120)]);
  expect(d.moved.map((x) => x.key)).toEqual(['a', 'b']);
  expect(d.moved[0].score).toBeCloseTo(3);
  expect(d.moved[0].direction).toBe('up');
});

test('a zero baseline is measured against the floor, not divided by zero', () => {
  const d = diffReadings([r('a', 0, 'count', 5)], [r('a', 50, 'count', 5)]);
  expect(Number.isFinite(d.moved[0].score)).toBe(true);
  expect(d.moved[0].score).toBe(10);
  expect(d.moved[0].sentence).toContain('It was zero at A');
});

test('values below the floor on both sides are dropped and counted', () => {
  const d = diffReadings([r('a', 0, 'count', 5), r('b', 1, 'count', 5)], [r('a', 2, 'count', 5), r('b', 1, 'count', 5)]);
  expect(d.moved).toEqual([]);
  expect(d.unchanged).toEqual([]);
  expect(d.tiny).toBe(2);
});

test('a metric on one side only is new or gone, never zero, and ranks above numeric moves', () => {
  const d = diffReadings([r('gone', 50), r('x', 10)], [r('new', 50), r('x', 100)]);
  const by = Object.fromEntries(d.moved.map((x) => [x.key, x]));
  expect(by.new.direction).toBe('new');
  expect(by.new.a).toBeNull();
  expect(by.new.change).toBe('new at B');
  expect(by.gone.direction).toBe('gone');
  expect(by.gone.b).toBeNull();
  expect(d.moved.at(-1)?.key).toBe('x');
  expect(by.new.sentence).toContain('not at A');
  expect(by.gone.sentence).toContain('not at B');
});

test('equal values are reported as unchanged and not ranked', () => {
  const d = diffReadings([r('a', 20)], [r('a', 20)]);
  expect(d.moved).toEqual([]);
  expect(d.unchanged[0].sentence).toContain('the same at both times');
});

test('sentences carry the unit and say how much', () => {
  expect(sentenceFor('block p99 latency', 10e6, 60e6, 'ns')).toBe('block p99 latency rose from 10 ms to 60 ms, 6 times as much.');
  expect(sentenceFor('requests', 100, 130, 'count')).toBe('requests rose from 100 to 130, 30% more.');
  expect(sentenceFor('requests', 100, 40, 'count')).toBe('requests fell from 100 to 40, 2.5 times less.');
  expect(sentenceFor('requests', 100, 0, 'count')).toBe('requests fell from 100 to 0: nothing at B.');
  expect(sentenceFor('share', 10, 22, 'percent')).toBe('share rose from 10% to 22%, 12 points higher.');
});

test('verdict causes that appear, go or change confidence are listed', () => {
  const out = findingChanges(
    [{ cause: 'storage_latency', confidence: 'medium' }, { cause: 'tcp_retransmits', confidence: 'low' }, { cause: 'no_history' }],
    [{ cause: 'storage_latency', confidence: 'high' }, { cause: 'cpu_preempted', confidence: 'high' }],
  );
  expect(out).toEqual([
    'storage latency went from medium to high confidence, more strongly supported.',
    'New at B: cpu preempted (high confidence).',
    'No longer named at B: tcp retransmits.',
  ]);
});

test('datetime-local values are in local time, and A defaults to an hour before now', () => {
  const d = new Date(2026, 8, 20, 3, 5);
  expect(toLocalInput(d)).toBe('2026-09-20T03:05');
  expect(defaultA(d)).toBe('2026-09-20T02:05');
});
