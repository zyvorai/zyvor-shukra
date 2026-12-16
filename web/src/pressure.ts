// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/**
 * Three pressure readings for one VM, from numbers the daemon already measures: how long its vCPUs waited for
 * a host CPU, how long its block requests queued, and how hard the host's memory reclaim was working on the
 * VMM process. Each gets a level. The cut-offs are rules of thumb, kept here in one place so they can be
 * argued with; the console always shows the measured number beside the level.
 */

export type Level = 'none' | 'calm' | 'some' | 'severe';
export type Row = Record<string, unknown>;

export type Gauge = {
  key: 'cpu' | 'io' | 'mem';
  label: string;
  level: Level;
  /** 0 to 1: how full the bar is. Zero when nothing was measured. */
  fill: number;
  /** The measured number, ready to show. Empty when nothing was measured. */
  value: string;
  /** One line saying what is being read. */
  note: string;
};

/** Level cut-offs: at or above `some` is "some", at or above `severe` is "severe". */
export const CUTOFFS = {
  /** Share of the time a vCPU wanted a CPU that it spent waiting. */
  cpu: { some: 0.01, severe: 0.05 },
  /** Block queue time, p99, in nanoseconds. */
  io: { some: 1_000_000, severe: 10_000_000 },
  /** Direct reclaim stall, p99, in nanoseconds. */
  mem: { some: 1_000_000, severe: 10_000_000 },
} as const;

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export function levelFor(value: number, cut: { some: number; severe: number }): Level {
  if (value >= cut.severe) return 'severe';
  if (value >= cut.some) return 'some';
  return 'calm';
}

/** A bar that is a quarter full at "some", half full at "severe", and full at twice that. */
export function fillFor(value: number, cut: { some: number; severe: number }): number {
  if (value <= 0) return 0;
  return Math.min(1, value / (cut.severe * 2));
}

const fmtMs = (ns: number) => (ns >= 1_000_000 ? `${(ns / 1_000_000).toFixed(ns >= 10_000_000 ? 0 : 1)} ms` : `${Math.round(ns / 1000)} µs`);

/** The share of its wanted CPU time a VM's vCPUs spent waiting, or null when the sched program has not measured it. */
export function cpuWaitShare(sched: Row | undefined): number | null {
  if (!sched || sched.measured === false) return null;
  const waited = num(sched.vcpuPreemptedNs);
  const ran = num(sched.onCpuNs);
  if (waited + ran === 0) return null;
  return waited / (waited + ran);
}

export function gauges(rows: { sched?: Row; block?: Row; mem?: Row }): Gauge[] {
  const out: Gauge[] = [];

  const share = cpuWaitShare(rows.sched);
  out.push(
    share === null
      ? { key: 'cpu', label: 'CPU wait', level: 'none', fill: 0, value: '', note: 'Not measured: the sched program has no data for this VM.' }
      : {
          key: 'cpu',
          label: 'CPU wait',
          level: levelFor(share, CUTOFFS.cpu),
          fill: fillFor(share, CUTOFFS.cpu),
          value: `${share >= 0.1 ? Math.round(share * 100) : (share * 100).toFixed(1)}%`,
          note: 'Share of the time its vCPUs wanted a host CPU and waited for one.',
        },
  );

  const b = rows.block;
  const queue = b && b.measured !== false ? Math.max(num(b.queueReadP99Ns), num(b.queueWriteP99Ns)) : 0;
  out.push(
    queue === 0
      ? { key: 'io', label: 'I/O queue', level: 'none', fill: 0, value: '', note: 'Not measured: no block requests seen for this VM.' }
      : {
          key: 'io',
          label: 'I/O queue',
          level: levelFor(queue, CUTOFFS.io),
          fill: fillFor(queue, CUTOFFS.io),
          value: fmtMs(queue),
          note: 'Worst p99 time a block request waited before the device took it.',
        },
  );

  const m = rows.mem;
  if (!m || m.measured === false) {
    out.push({ key: 'mem', label: 'Memory', level: 'none', fill: 0, value: '', note: 'Not measured: the mem program has no data for this VM.' });
  } else {
    const oom = num(m.oomKills);
    const stall = num(m.reclaimP99Ns);
    const level: Level = oom > 0 ? 'severe' : num(m.reclaimCount) === 0 ? 'calm' : levelFor(stall, CUTOFFS.mem);
    out.push({
      key: 'mem',
      label: 'Memory',
      level,
      fill: oom > 0 ? 1 : fillFor(stall, CUTOFFS.mem),
      value: oom > 0 ? `${oom} OOM kill${oom === 1 ? '' : 's'}` : num(m.reclaimCount) === 0 ? 'no stalls' : fmtMs(stall),
      note: 'Host reclaim stalls of the VMM process (p99), or an OOM kill. Not the guest’s own memory.',
    });
  }
  return out;
}

/** The worst level among the gauges that measured something; none when none did. */
export function worstLevel(gs: Gauge[]): Level {
  const order: Level[] = ['none', 'calm', 'some', 'severe'];
  return gs.reduce<Level>((w, g) => (order.indexOf(g.level) > order.indexOf(w) ? g.level : w), 'none');
}

export const LEVEL_WORD: Record<Level, string> = { none: 'not measured', calm: 'calm', some: 'some pressure', severe: 'severe pressure' };
