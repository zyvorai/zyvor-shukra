// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { expect, test } from 'vitest';
import { biggestSource, buildMatrix } from './matrix';
import { CUTOFFS, cpuWaitShare, fillFor, gauges, levelFor, worstLevel } from './pressure';

test('levels switch exactly at the cut-offs', () => {
  expect(levelFor(0.0099, CUTOFFS.cpu)).toBe('calm');
  expect(levelFor(0.01, CUTOFFS.cpu)).toBe('some');
  expect(levelFor(0.0499, CUTOFFS.cpu)).toBe('some');
  expect(levelFor(0.05, CUTOFFS.cpu)).toBe('severe');
});

test('the bar is empty for nothing, half full at severe and never over full', () => {
  expect(fillFor(0, CUTOFFS.cpu)).toBe(0);
  expect(fillFor(-1, CUTOFFS.cpu)).toBe(0);
  expect(fillFor(CUTOFFS.cpu.severe, CUTOFFS.cpu)).toBeCloseTo(0.5);
  expect(fillFor(9, CUTOFFS.cpu)).toBe(1);
});

test('CPU wait is the share of wanted CPU time spent waiting, and null with nothing measured', () => {
  expect(cpuWaitShare({ onCpuNs: 750, vcpuPreemptedNs: 250 })).toBeCloseTo(0.25);
  expect(cpuWaitShare({ onCpuNs: 0, vcpuPreemptedNs: 0 })).toBeNull();
  expect(cpuWaitShare(undefined)).toBeNull();
  expect(cpuWaitShare({ onCpuNs: 5, vcpuPreemptedNs: 5, measured: false })).toBeNull();
  expect(cpuWaitShare({ onCpuNs: 'x', vcpuPreemptedNs: NaN })).toBeNull();
});

test('an unmeasured VM shows three "not measured" gauges and no invented numbers', () => {
  const g = gauges({});
  expect(g.map((x) => x.level)).toEqual(['none', 'none', 'none']);
  expect(g.every((x) => x.value === '' && x.fill === 0)).toBe(true);
  expect(g[0].note).toMatch(/Not measured/);
  expect(worstLevel(g)).toBe('none');
});

test('each gauge reads its own number and the worst level wins', () => {
  const g = gauges({
    sched: { onCpuNs: 870_000_000, vcpuPreemptedNs: 240_000_000 },
    block: { queueReadP99Ns: 4_000_000, queueWriteP99Ns: 9_000_000 },
    mem: { reclaimCount: 14, reclaimP99Ns: 12_000_000, oomKills: 0 },
  });
  expect(g[0].level).toBe('severe');
  expect(g[0].value).toBe('22%');
  expect(g[1].level).toBe('some');
  expect(g[1].value).toBe('9.0 ms');
  expect(g[2].level).toBe('severe');
  expect(g[2].value).toBe('12 ms');
  expect(worstLevel(g)).toBe('severe');
});

test('an OOM kill is severe whatever the stall time, and no stalls is calm', () => {
  expect(gauges({ mem: { reclaimCount: 0, oomKills: 1 } })[2]).toMatchObject({ level: 'severe', value: '1 OOM kill', fill: 1 });
  expect(gauges({ mem: { reclaimCount: 0, oomKills: 0 } })[2]).toMatchObject({ level: 'calm', value: 'no stalls' });
  expect(gauges({ mem: { reclaimCount: 3, reclaimP99Ns: 200_000, oomKills: 0 } })[2].level).toBe('calm');
});

const victims = [
  { vm: 'a', preemptedNs: 100, byOtherVmsNs: 80, bySelfNs: 0, byHostNs: 20 },
  { vm: 'b', preemptedNs: 300, byOtherVmsNs: 150, bySelfNs: 50, byHostNs: 100 },
  { vm: 'c', preemptedNs: 0, byOtherVmsNs: 0, bySelfNs: 0, byHostNs: 0 },
];
const pairs = [
  { victim: 'a', culprit: 'b', preemptedNs: 80, share: 0.8 },
  { victim: 'b', culprit: 'a', preemptedNs: 100, share: 0.33 },
  { victim: 'b', culprit: 'c', preemptedNs: 50, share: 0.17 },
];

test('the grid has one row per preempted VM, worst first, and columns for who took the most', () => {
  const m = buildMatrix(victims, pairs);
  expect(m.rows.map((r) => r.vm)).toEqual(['b', 'a']); // c lost nothing, so it has no row
  expect(m.culprits).toEqual(['a', 'b', 'c']); // a took 100 in all, b took 80, c took 50
});

test('a cell is its share of that VM own lost CPU, and sources that took nothing are zero', () => {
  const m = buildMatrix(victims, pairs);
  const b = m.rows[0];
  expect(b.cells[m.culprits.indexOf('a')].share).toBeCloseTo(100 / 300);
  expect(b.cells[m.culprits.indexOf('b')].ns).toBe(0); // a VM never preempts itself through a pair
  expect(b.self.share).toBeCloseTo(50 / 300);
  expect(b.host.share).toBeCloseTo(100 / 300);
  expect(buildMatrix([], []).rows).toEqual([]);
});

test('bad numbers become zero and a share never passes one', () => {
  const m = buildMatrix([{ vm: 'a', preemptedNs: 10, byOtherVmsNs: 0, bySelfNs: NaN, byHostNs: 99 }], [{ victim: 'a', culprit: 'x', preemptedNs: 50, share: 1 }]);
  expect(m.rows[0].self.ns).toBe(0);
  expect(m.rows[0].host.share).toBe(1);
  expect(m.rows[0].cells[0].share).toBe(1);
});

test('the biggest source is named in words, and a VM that lost nothing has none', () => {
  const m = buildMatrix(victims, pairs);
  expect(biggestSource(m, 'a')).toBe('b took 80% of it');
  expect(biggestSource(m, 'b')).toBe('a took 33% of it'); // a and host tasks tie at 100; a VM column comes first
  expect(biggestSource(m, 'c')).toBe('');
  expect(biggestSource(m, 'nope')).toBe('');
});
