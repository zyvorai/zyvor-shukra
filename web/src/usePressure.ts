// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { gauges, type Gauge, type Row } from './pressure';
import { LIVE_MS, useAPI } from './useAPI';

/** The VM a row is about: some endpoints send the name, others the whole VM object. */
function vmName(r: Row): string {
  const v = r.vm;
  if (typeof v === 'string') return v;
  return v && typeof v === 'object' && typeof (v as { name?: unknown }).name === 'string' ? (v as { name: string }).name : '';
}

const find = (rows: Row[] | undefined, name: string) => (rows ?? []).find((r) => vmName(r) === name);

/** Pressure gauges for any VM, from the sched, block and memory traces. One fetch of each, shared by every card. */
export function usePressure() {
  const sched = useAPI<{ rows: Row[] }>('/api/v1/trace/sched', { refreshMs: LIVE_MS });
  const block = useAPI<{ rows: Row[] }>('/api/v1/trace/block', { refreshMs: LIVE_MS });
  const mem = useAPI<{ rows: Row[] }>('/api/v1/trace/memory', { refreshMs: LIVE_MS });
  const ready = sched.data !== null && block.data !== null && mem.data !== null;
  return {
    ready,
    gaugesFor: (name: string): Gauge[] => gauges({ sched: find(sched.data?.rows, name), block: find(block.data?.rows, name), mem: find(mem.data?.rows, name) }),
  };
}
