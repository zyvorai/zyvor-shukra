// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/** Fixture answers for /api/v1/incident?at=... on the Compare page. Fixture mode only. */

const MIN = 60_000;

const kinds = (counts: Record<string, number>) => Object.entries(counts).flatMap(([kind, n]) => Array.from({ length: n }, () => ({ kind })));

/** Returns the incident bundle for a past moment, or null when the request has no `at` (the caller falls back). */
export function compareIncident(vm: string, at: string | null, nowMs: number): unknown {
  if (!at) return null;
  const t = Date.parse(at);
  const age = nowMs - t;
  const base = { product: 'shukra', vm, at, window: '15m0s', isolations: [], allowList: [] };
  if (!Number.isFinite(t) || age > 12 * 60 * MIN) {
    return {
      ...base,
      explain: {
        vm: { name: vm }, question: 'why was this VM slow?', window: 'none', at,
        findings: [{ cause: 'no_history', confidence: 'high', summary: 'No snapshot is stored at or before ' + at + '. History starts when the daemon first ran with -data-dir, and only the newest is kept.' }],
        evidence: [], missing: ['stored history for that time'], events: [],
      },
      detections: [], events: [],
    };
  }
  const quiet = age > 30 * MIN;
  const findings = quiet
    ? [{ cause: 'storage_latency', confidence: 'medium', summary: 'Block requests from QEMU take long.', evidence: ['Block write p99 is up to 11.2 ms (slowest 14 ms) across 410 requests.'] }]
    : [
        { cause: 'storage_latency', confidence: 'high', summary: 'Block requests from QEMU take long.', evidence: ['Block write p99 is up to 33.6 ms (slowest 28 ms) across 940 requests.'] },
        { cause: 'cpu_preempted', confidence: 'high', summary: 'The host took CPU away from this VM\'s vCPUs.', evidence: ['The vCPU threads were runnable but off a host CPU for 240 ms over 31 preemptions, 28% of the time they wanted to run.'] },
      ];
  return {
    ...base,
    explain: { vm: { name: vm }, question: 'why was this VM slow?', window: '15m0s', at, resolution: '5m0s snapshots: the verdict stands on two stored snapshots', findings, evidence: [], missing: [], events: [] },
    detections: quiet ? [] : [{ kind: 'detection' }, { kind: 'detection' }],
    events: kinds(quiet ? { tcp_connect: 12, block_slow: 3, sched_delay: 1 } : { tcp_connect: 48, block_slow: 31, sched_delay: 22, tcp_retransmit: 9 }),
  };
}
