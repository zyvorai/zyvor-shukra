// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/**
 * Hubble-style filters for the connection tables, kept apart from the components so they can be tested.
 *
 * Every chip is derived from a field the daemon really sends (see internal/event/event.go):
 *   verdict   from `blocked` (dropped), `policy` === "audit" (would have been dropped) and, for an event seen on a
 *             VM tap, the absence of both (allowed). Host events carry no verdict, so they never get one.
 *   direction from `kind`: guest_inbound is to the guest; guest_connect, guest_flow, guest_dns and guest_tls are
 *             from the guest. Host kinds have no direction.
 *   protocol  from `proto` ("tcp" or "udp", set on tap events).
 *   VM        from `vm.name`, with NO_VM for events that belong to no VM.
 *
 * A chip is offered only when at least one event has that value. Nothing is invented for a field the data lacks.
 */

import { type Ev, hasText, inVM, NO_VM, vmOf } from './eventView';

export type Verdict = 'allowed' | 'dropped' | 'audit';
export type Direction = 'from-guest' | 'to-guest';

export const VERDICTS: readonly Verdict[] = ['allowed', 'dropped', 'audit'];
export const DIRECTIONS: readonly Direction[] = ['from-guest', 'to-guest'];

export const VERDICT_LABEL: Record<Verdict, string> = { allowed: 'allowed', dropped: 'dropped', audit: 'would be blocked (audit)' };
export const DIRECTION_LABEL: Record<Direction, string> = { 'from-guest': 'from the guest', 'to-guest': 'to the guest' };

/** Within one group the chosen values are alternatives (OR). The groups, and the search text, all have to hold (AND). */
export type FilterState = {
  verdict: Verdict[];
  dir: Direction[];
  proto: string[];
  vm: string[];
  q: string;
};

export const EMPTY_FILTER: FilterState = { verdict: [], dir: [], proto: [], vm: [], q: '' };

const FROM_GUEST = new Set(['guest_connect', 'guest_flow', 'guest_dns', 'guest_tls']);

/** What happened to the event, or undefined when the daemon says nothing about it (host events). */
export function verdictOf(e: Ev): Verdict | undefined {
  if (e.blocked === true) return 'dropped';
  if (e.policy === 'audit') return 'audit';
  if (e.attribution === 'guest-tap' || (typeof e.iface === 'string' && e.iface !== '')) return 'allowed';
  return undefined;
}

export function directionOf(e: Ev): Direction | undefined {
  if (e.kind === 'guest_inbound') return 'to-guest';
  if (typeof e.kind === 'string' && FROM_GUEST.has(e.kind)) return 'from-guest';
  return undefined;
}

export function protoOf(e: Ev): string {
  return typeof e.proto === 'string' ? e.proto : '';
}

export function isActive(f: FilterState): boolean {
  return f.verdict.length > 0 || f.dir.length > 0 || f.proto.length > 0 || f.vm.length > 0 || f.q.trim() !== '';
}

export function matches(e: Ev, f: FilterState): boolean {
  if (f.verdict.length > 0) {
    const v = verdictOf(e);
    if (v === undefined || !f.verdict.includes(v)) return false;
  }
  if (f.dir.length > 0) {
    const d = directionOf(e);
    if (d === undefined || !f.dir.includes(d)) return false;
  }
  if (f.proto.length > 0 && !f.proto.includes(protoOf(e))) return false;
  if (f.vm.length > 0 && !f.vm.some((v) => inVM(e, v))) return false;
  return hasText(e, f.q);
}

export function applyFilters<T extends Ev>(events: T[], f: FilterState): T[] {
  return events.filter((e) => matches(e, f));
}

export type Chip = { group: 'verdict' | 'dir' | 'proto' | 'vm'; value: string; label: string; count: number; on: boolean };

function tally(values: (string | undefined)[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const v of values) if (v !== undefined && v !== '') m.set(v, (m.get(v) ?? 0) + 1);
  return m;
}

/**
 * The chips that make sense for these events, with how many events carry each value. A value that is chosen but
 * absent from the data (a shared link, an event that aged out) is still listed with a count of 0 so it can be
 * switched off. Order is fixed for verdict and direction, and by count then name for protocol and VM.
 */
export function chipsFor(events: Ev[], f: FilterState = EMPTY_FILTER): Chip[] {
  const chips: Chip[] = [];
  const verdicts = tally(events.map(verdictOf));
  for (const v of VERDICTS) {
    const on = f.verdict.includes(v);
    if (verdicts.has(v) || on) chips.push({ group: 'verdict', value: v, label: VERDICT_LABEL[v], count: verdicts.get(v) ?? 0, on });
  }
  const dirs = tally(events.map(directionOf));
  for (const d of DIRECTIONS) {
    const on = f.dir.includes(d);
    if (dirs.has(d) || on) chips.push({ group: 'dir', value: d, label: DIRECTION_LABEL[d], count: dirs.get(d) ?? 0, on });
  }
  const sorted = (m: Map<string, number>, chosen: string[]) => {
    const names = new Set([...m.keys(), ...chosen]);
    return [...names].sort((a, b) => (m.get(b) ?? 0) - (m.get(a) ?? 0) || a.localeCompare(b));
  };
  const protos = tally(events.map(protoOf));
  for (const p of sorted(protos, f.proto)) chips.push({ group: 'proto', value: p, label: p, count: protos.get(p) ?? 0, on: f.proto.includes(p) });
  const vms = tally(events.map((e) => vmOf(e) || NO_VM));
  for (const v of sorted(vms, f.vm)) chips.push({ group: 'vm', value: v, label: v === NO_VM ? 'host processes' : v, count: vms.get(v) ?? 0, on: f.vm.includes(v) });
  return chips;
}

/** Switch one chip on or off. */
export function toggle(f: FilterState, group: Chip['group'], value: string): FilterState {
  const list = f[group] as string[];
  const next = list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  return { ...f, [group]: next } as FilterState;
}

/** The filter as URL parameters. Repeated keys carry several values, so a VM name may hold any character. */
export function toQuery(f: FilterState): URLSearchParams {
  const q = new URLSearchParams();
  for (const v of f.verdict) q.append('verdict', v);
  for (const d of f.dir) q.append('dir', d);
  for (const p of f.proto) q.append('proto', p);
  for (const v of f.vm) q.append('vm', v);
  if (f.q.trim() !== '') q.set('q', f.q);
  return q;
}

export function fromQuery(q: URLSearchParams): FilterState {
  const uniq = (xs: string[]) => [...new Set(xs)];
  return {
    verdict: uniq(q.getAll('verdict')).filter((v): v is Verdict => (VERDICTS as readonly string[]).includes(v)),
    dir: uniq(q.getAll('dir')).filter((d): d is Direction => (DIRECTIONS as readonly string[]).includes(d)),
    proto: uniq(q.getAll('proto')).filter((p) => p !== ''),
    vm: uniq(q.getAll('vm')).filter((v) => v !== ''),
    q: q.get('q') ?? '',
  };
}

/** A stable identity for an event across refreshes: its sequence number, else its whole content. */
export function eventKey(e: Ev): string {
  return e.seq !== undefined ? `seq:${String(e.seq)}` : JSON.stringify(e);
}
