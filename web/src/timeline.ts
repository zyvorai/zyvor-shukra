// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/**
 * The incident timeline: one lane per VM on a shared time axis. This file is the logic only (turning
 * what the daemon returns into marks, placing them on the axis, and folding marks that would sit on
 * top of each other), so it can be tested without a page.
 *
 * Nothing here invents an event. A mark exists only when a feed gave a timestamp for it. Where the
 * daemon keeps only a counter (the memory trace) or only the latest change (egress policy), that is
 * said in words and not drawn as if it had a history.
 */

export type MarkKind = 'detection' | 'oom' | 'reclaim' | 'isolate' | 'release' | 'response' | 'policy' | 'forget' | 'retransmit';

export type Mark = {
  id: string;
  vm: string;
  /** Milliseconds since the epoch. */
  ts: number;
  kind: MarkKind;
  /** A short phrase naming what happened. Always shown as text, never only as a shape. */
  label: string;
  /** Only for detections: low, medium, high and so on, as the rule set it. */
  severity?: string;
  detail: string;
  /** Which daemon feed gave it. */
  source: string;
};

/** What the page sends in. Every field is optional because any feed can fail or be off. */
export type DaemonEvent = {
  seq?: number;
  kind?: string;
  ts?: string;
  vm?: { name?: string };
  rule?: string;
  severity?: string;
  message?: string;
  dst?: string;
  dport?: number;
  comm?: string;
  latency_ns?: number;
};
export type DaemonIsolation = {
  vm?: string;
  enforcement?: string;
  applied?: boolean;
  reason?: string;
  audit?: { ts?: string; vm?: string; actor?: string; action?: string; result?: string; op?: string };
  /** An older flat shape, tolerated so a stored fixture still draws. */
  ts?: string;
  action?: string;
  actor?: string;
  result?: string;
};
export type DaemonAction = {
  id?: string;
  vm?: string;
  response?: string;
  mode?: string;
  rule?: string;
  severity?: string;
  status?: string;
  created?: string;
  decided?: string;
  decidedBy?: string;
  released?: string;
  result?: string;
  guardrail?: string;
};
export type DaemonPolicy = {
  vm?: string;
  mode?: string;
  allow?: string[];
  applied?: string;
  by?: string;
  op?: string;
  revert?: { until?: string; to?: string } | null;
};
export type DaemonMemory = { vm?: string; oomKills?: number; reclaimCount?: number };

export type Feeds = {
  events?: DaemonEvent[];
  detections?: DaemonEvent[];
  recorder?: DaemonEvent[];
  isolations?: DaemonIsolation[];
  actions?: DaemonAction[];
  policies?: DaemonPolicy[];
};

/** Parses an RFC 3339 time. Null for anything else, and for Go's zero time, which means "never". */
export function parseTs(raw: unknown): number | null {
  if (typeof raw !== 'string' || raw === '') return null;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return null;
  if (ms < Date.UTC(1971, 0, 1)) return null;
  return ms;
}

const seconds = (ns: number) => (ns >= 1e6 ? `${(ns / 1e6).toFixed(ns >= 1e7 ? 0 : 1)} ms` : `${Math.round(ns / 1e3)} us`);

type Draft = Omit<Mark, 'id'> & { key: string };

function fromEvent(e: DaemonEvent, source: string): Draft | null {
  const ts = parseTs(e.ts);
  if (ts === null) return null;
  const vm = e.vm?.name ?? '';
  const where = e.dst ? ` to ${e.dst}${e.dport ? ':' + e.dport : ''}` : '';
  const key = [e.kind, e.ts, vm, e.rule ?? '', e.message ?? '', e.dst ?? '', e.dport ?? ''].join('|');
  switch (e.kind) {
    case 'detection': {
      if (e.rule === 'baseline-forgotten') {
        return { key, vm, ts, kind: 'forget', label: 'Baseline forgotten', detail: e.message || 'The learned baseline was forgotten; the VM is learning again.', source };
      }
      const sev = (e.severity || 'info').toLowerCase();
      return { key, vm, ts, kind: 'detection', severity: sev, label: `Detection (${sev})${e.rule ? ': ' + e.rule : ''}`, detail: e.message || e.rule || 'A rule matched.', source };
    }
    case 'oom_kill':
      return { key, vm, ts, kind: 'oom', label: 'OOM kill', detail: e.message || 'The host killed the VMM process for lack of memory.', source };
    case 'reclaim_stall':
      return { key, vm, ts, kind: 'reclaim', label: 'Reclaim stall', detail: e.message || (e.latency_ns ? `Direct reclaim stalled the VMM for ${seconds(e.latency_ns)}.` : 'Direct reclaim stalled the VMM.'), source };
    case 'tcp_retransmit':
      return { key, vm, ts, kind: 'retransmit', label: 'TCP retransmit', detail: e.message || `A TCP segment was retransmitted${where}.`, source };
    default:
      return null;
  }
}

function fromIsolation(i: DaemonIsolation): Draft | null {
  const ts = parseTs(i.audit?.ts ?? i.ts);
  if (ts === null) return null;
  const vm = i.audit?.vm ?? i.vm ?? '';
  const action = i.audit?.action ?? i.action ?? '';
  const result = i.audit?.result ?? i.result ?? '';
  const actor = i.audit?.actor ?? i.actor ?? '';
  const kind: MarkKind = action === 'release' ? 'release' : 'isolate';
  const done = i.applied === false || result === 'refused' || result === 'failed' ? ` (${result || 'not applied'})` : '';
  const detail = [`${kind === 'release' ? 'Release' : 'Isolate'} request: ${result || 'no result recorded'}.`, actor ? `By ${actor}.` : '', i.reason ? i.reason : '', i.enforcement ? `Enforcement: ${i.enforcement}.` : ''].filter(Boolean).join(' ');
  return { key: `iso|${i.audit?.ts ?? i.ts}|${vm}|${action}`, vm, ts, kind, label: (kind === 'release' ? 'Released' : 'Isolated') + done, detail, source: 'isolations' };
}

function fromAction(a: DaemonAction): Draft[] {
  const out: Draft[] = [];
  const vm = a.vm ?? '';
  const id = a.id ?? '';
  const created = parseTs(a.created);
  if (created !== null) {
    out.push({
      key: `act|${id}|created`, vm, ts: created, kind: 'response',
      label: `Response ${a.mode === 'enforce' ? 'enforced' : 'proposed'}: ${a.response || 'unnamed'}`,
      detail: `Rule ${a.rule || 'unknown'}${a.severity ? ' (' + a.severity + ')' : ''} set off a response in ${a.mode || 'unknown'} mode. It is now ${a.status || 'of unknown status'}.${a.guardrail ? ' Guardrail: ' + a.guardrail + '.' : ''}${a.result ? ' ' + a.result : ''}`,
      source: 'actions',
    });
  }
  const decided = parseTs(a.decided);
  if (decided !== null) {
    out.push({ key: `act|${id}|decided`, vm, ts: decided, kind: 'response', label: `Response ${a.status || 'decided'}`, detail: `${a.response || 'A response'} was decided${a.decidedBy ? ' by ' + a.decidedBy : ''}. Status: ${a.status || 'unknown'}.`, source: 'actions' });
  }
  const released = parseTs(a.released);
  if (released !== null) {
    out.push({ key: `act|${id}|released`, vm, ts: released, kind: 'release', label: 'Released after a response', detail: `The isolation made by ${a.response || 'a response'} was released.`, source: 'actions' });
  }
  return out;
}

function fromPolicy(p: DaemonPolicy): Draft | null {
  const ts = parseTs(p.applied);
  if (ts === null) return null;
  const vm = p.vm ?? '';
  const mode = p.mode ?? '';
  let label: string;
  if (p.op === 'confirm') label = 'Policy confirmed';
  else if (p.op === 'remove' || mode === 'off') label = 'Policy removed';
  else if (mode === 'audit') label = 'Policy audit';
  else if (mode === 'enforce') label = 'Policy enforced';
  else label = 'Policy changed';
  const until = parseTs(p.revert?.until);
  const detail = [
    `Egress policy mode ${mode || 'unknown'}${p.allow ? ` with ${p.allow.length} allowed network${p.allow.length === 1 ? '' : 's'}` : ''}.`,
    p.by ? `By ${p.by}.` : '',
    until !== null ? `Goes back to ${p.revert?.to || 'what it replaced'} at ${new Date(until).toISOString()} unless confirmed.` : '',
    'The daemon keeps only the latest change per VM.',
  ].filter(Boolean).join(' ');
  return { key: `pol|${p.vm}|${p.applied}`, vm, ts, kind: 'policy', label, detail, source: 'policy' };
}

export type Collected = { marks: Mark[]; skipped: number };

/**
 * Turns every feed into marks. The same event often arrives from more than one feed (the event log,
 * the detections list and the recorder overlap), so equal ones are folded into one. A record with no
 * usable time is counted in skipped and left out, never placed at a guessed time.
 */
export function collectMarks(feeds: Feeds): Collected {
  const drafts: Draft[] = [];
  let skipped = 0;
  const push = (d: Draft | null) => (d === null ? (skipped += 1) : drafts.push(d));
  const lists: [DaemonEvent[] | undefined, string][] = [[feeds.events, 'events'], [feeds.detections, 'detections'], [feeds.recorder, 'recorder']];
  for (const [list, source] of lists) {
    for (const e of list ?? []) {
      const kinds = ['detection', 'oom_kill', 'reclaim_stall', 'tcp_retransmit'];
      if (!kinds.includes(e.kind ?? '')) continue; // other kinds are not part of this view, so they are not "skipped"
      push(fromEvent(e, source));
    }
  }
  for (const i of feeds.isolations ?? []) push(fromIsolation(i));
  for (const a of feeds.actions ?? []) {
    const ds = fromAction(a);
    if (ds.length === 0) skipped += 1;
    drafts.push(...ds);
  }
  for (const p of feeds.policies ?? []) {
    if (p.applied === undefined || p.applied === '') continue; // a VM with no policy has no change to show
    push(fromPolicy(p));
  }
  const seen = new Map<string, Draft>();
  for (const d of drafts) if (!seen.has(d.key)) seen.set(d.key, d);
  const sorted = [...seen.values()].sort((a, b) => a.ts - b.ts || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const marks = sorted.map(({ key: _key, ...m }, n) => ({ ...m, id: `m${n}` }));
  return { marks, skipped };
}

// ---- The axis ----------------------------------------------------------------------------------

export type WindowChoice = { id: string; label: string; ms: number };
export const WINDOWS: readonly WindowChoice[] = [
  { id: '15m', label: 'Last 15 min', ms: 15 * 60_000 },
  { id: '1h', label: 'Last 1 h', ms: 60 * 60_000 },
  { id: '6h', label: 'Last 6 h', ms: 6 * 60 * 60_000 },
  { id: '24h', label: 'Last 24 h', ms: 24 * 60 * 60_000 },
];
export const DEFAULT_WINDOW = '1h';

export function windowById(id: string): WindowChoice {
  return WINDOWS.find((w) => w.id === id) ?? WINDOWS.find((w) => w.id === DEFAULT_WINDOW)!;
}

/** The track is laid out on this many logical units and drawn as a percentage, so it scales with the page. */
export const TRACK_UNITS = 1000;
/** Marks closer than this (in track units) fold into one cluster. */
export const MIN_GAP_UNITS = 24;

/** Where ts sits on the axis, 0 at the start and 1 at the end. Null when it is outside the window. Both edges count as inside. */
export function position(ts: number, start: number, end: number): number | null {
  if (!(end > start) || !Number.isFinite(ts) || ts < start || ts > end) return null;
  return (ts - start) / (end - start);
}

/** The marks inside [start, end], edges included, and how many fell outside. */
export function clipToWindow(marks: Mark[], start: number, end: number): { inside: Mark[]; outside: number } {
  const inside = marks.filter((m) => position(m.ts, start, end) !== null);
  return { inside, outside: marks.length - inside.length };
}

export type Cluster = {
  /** Stable for the same first mark, so a selection survives a refresh that adds later marks. */
  id: string;
  marks: Mark[];
  /** 0..1 on the axis: the average of the folded marks. */
  at: number;
  /** One kind when all agree, otherwise 'mixed'. */
  kind: MarkKind | 'mixed';
  first: number;
  last: number;
};

/**
 * Folds marks that would overlap. Marks are walked in time order (ties by id) and a mark joins the
 * open cluster when it is within minGap units of the cluster's first mark, so a long run of marks
 * cannot chain into one blob. Marks must already be inside the window.
 */
export function clusterMarks(marks: Mark[], start: number, end: number, units = TRACK_UNITS, minGap = MIN_GAP_UNITS): Cluster[] {
  const sorted = [...marks].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const out: Cluster[] = [];
  let open: { marks: Mark[]; anchor: number } | null = null;
  const close = () => {
    if (open === null) return;
    const ms = open.marks;
    const xs = ms.map((m) => position(m.ts, start, end) ?? 0);
    const kinds = new Set(ms.map((m) => m.kind));
    out.push({
      id: `c:${ms[0].id}`,
      marks: ms,
      at: xs.reduce((a, b) => a + b, 0) / xs.length,
      kind: kinds.size === 1 ? ms[0].kind : 'mixed',
      first: ms[0].ts,
      last: ms[ms.length - 1].ts,
    });
    open = null;
  };
  for (const m of sorted) {
    const x = (position(m.ts, start, end) ?? 0) * units;
    if (open !== null && x - open.anchor < minGap) open.marks.push(m);
    else {
      close();
      open = { marks: [m], anchor: x };
    }
  }
  close();
  return out;
}

export type Lane = { vm: string; name: string; clusters: Cluster[]; count: number };

/** Lane name for events that do not name a VM. */
export const HOST_LANE = 'Host (no VM named)';

/**
 * One lane per VM: every VM the daemon lists, sorted by name so the order never jumps on a refresh,
 * then any VM that only shows up in the marks, then the host lane when something has no VM.
 * A VM with nothing in the window keeps its lane and says so.
 */
export function laneNames(known: string[], marks: Mark[]): string[] {
  const set = new Set(known.filter((n) => n !== ''));
  for (const m of marks) if (m.vm !== '') set.add(m.vm);
  const names = [...set].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (marks.some((m) => m.vm === '')) names.push('');
  return names;
}

export type Tick = { ts: number; at: number };
const STEPS = [60_000, 2 * 60_000, 5 * 60_000, 10 * 60_000, 15 * 60_000, 30 * 60_000, 3_600_000, 2 * 3_600_000, 3 * 3_600_000, 6 * 3_600_000];

/** Round-number gridlines inside the window, at most about maxTicks of them. */
export function ticks(start: number, end: number, maxTicks = 6): Tick[] {
  if (!(end > start)) return [];
  const span = end - start;
  const step = STEPS.find((s) => span / s <= maxTicks) ?? STEPS[STEPS.length - 1];
  const out: Tick[] = [];
  for (let t = Math.ceil(start / step) * step; t <= end; t += step) out.push({ ts: t, at: (t - start) / span });
  return out;
}

export type Timeline = {
  start: number;
  end: number;
  lanes: Lane[];
  ticks: Tick[];
  /** Marks outside the window, so the page can say how many are hidden by the choice of window. */
  outside: number;
  total: number;
};

export function buildTimeline(args: { marks: Mark[]; known: string[]; now: number; windowMs: number; units?: number; minGap?: number }): Timeline {
  const end = args.now;
  const start = end - args.windowMs;
  const { inside, outside } = clipToWindow(args.marks, start, end);
  const lanes = laneNames(args.known, args.marks).map((vm) => {
    const mine = inside.filter((m) => m.vm === vm);
    return { vm, name: vm === '' ? HOST_LANE : vm, clusters: clusterMarks(mine, start, end, args.units, args.minGap), count: mine.length };
  });
  return { start, end, lanes, ticks: ticks(start, end), outside, total: args.marks.length };
}

// ---- Looks: a shape and a word for each kind ---------------------------------------------------

export type KindStyle = { kind: MarkKind | 'mixed'; name: string; shape: string; filled: boolean; path: string };

/** Paths in a 14 by 14 box. Every kind has its own outline, so no two marks differ by colour alone. */
export const KIND_STYLES: readonly KindStyle[] = [
  { kind: 'detection', name: 'Detection', shape: 'circle', filled: true, path: 'M7 1.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11z' },
  { kind: 'oom', name: 'OOM kill', shape: 'cross', filled: true, path: 'M2.5 1l4.5 4.5L11.5 1L13 2.5L8.5 7L13 11.5L11.5 13L7 8.5L2.5 13L1 11.5L5.5 7L1 2.5z' },
  { kind: 'reclaim', name: 'Reclaim stall', shape: 'triangle down', filled: true, path: 'M1 2.5h12L7 12.5z' },
  { kind: 'isolate', name: 'Isolation', shape: 'square', filled: true, path: 'M2 2h10v10H2z' },
  { kind: 'release', name: 'Release', shape: 'open square', filled: false, path: 'M2.5 2.5h9v9h-9z' },
  { kind: 'response', name: 'Response action', shape: 'hexagon', filled: true, path: 'M7 1l5.2 3v6L7 13L1.8 10V4z' },
  { kind: 'policy', name: 'Policy change', shape: 'diamond', filled: true, path: 'M7 1l6 6l-6 6l-6-6z' },
  { kind: 'forget', name: 'Baseline forgotten', shape: 'ring', filled: false, path: 'M7 2.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9z' },
  { kind: 'retransmit', name: 'TCP retransmit', shape: 'triangle up', filled: true, path: 'M7 1.5l6 10.5H1z' },
  { kind: 'mixed', name: 'Several kinds', shape: 'plus', filled: true, path: 'M5.5 1h3v4.5H13v3H8.5V13h-3V8.5H1v-3h4.5z' },
];

export function styleOf(kind: MarkKind | 'mixed'): KindStyle {
  return KIND_STYLES.find((s) => s.kind === kind)!;
}

export function formatClock(ts: number, spanMs: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return spanMs > 6 * 3_600_000 ? `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}` : `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Plain-language name for a cluster, used as its accessible name. */
export function clusterName(vm: string, c: Cluster, spanMs: number): string {
  const where = vm === '' ? HOST_LANE : vm;
  const when = formatClock(c.first, spanMs);
  if (c.marks.length === 1) return `${where}: ${c.marks[0].label} at ${when}`;
  const counts = new Map<string, number>();
  for (const m of c.marks) counts.set(styleOf(m.kind).name, (counts.get(styleOf(m.kind).name) ?? 0) + 1);
  const parts = [...counts].map(([n, k]) => `${k} ${n}`).join(', ');
  return `${where}: ${c.marks.length} marks (${parts}) from ${when}`;
}

/**
 * The memory trace is a running total with no times. When it counts more OOM kills than the event
 * log can show, say so, because those kills happened but cannot be placed on the axis.
 */
export function memoryNotes(rows: DaemonMemory[], marks: Mark[]): string[] {
  const seen = new Map<string, number>();
  for (const m of marks) if (m.kind === 'oom') seen.set(m.vm, (seen.get(m.vm) ?? 0) + 1);
  const out: string[] = [];
  for (const r of [...rows].sort((a, b) => ((a.vm ?? '') < (b.vm ?? '') ? -1 : 1))) {
    const counted = r.oomKills ?? 0;
    const shown = seen.get(r.vm ?? '') ?? 0;
    if (counted > shown) out.push(`${r.vm}: the memory counter shows ${counted} OOM kill${counted === 1 ? '' : 's'} since the daemon started, but only ${shown} ${shown === 1 ? 'has' : 'have'} a time in the event log.`);
  }
  return out;
}
