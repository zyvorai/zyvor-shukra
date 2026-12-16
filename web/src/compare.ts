// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/**
 * "Compare two moments": what changed for one VM between a time A and a time B. Everything here is pure
 * so it can be tested. It reads only what /api/v1/incident returns for each moment (the stored-snapshot
 * verdict, the recorder's events and the detections) and never fills a gap with a guess.
 */

export type Unit = 'count' | 'ns' | 'percent';

/** One number read from one moment. floor is the smallest value in this unit that is worth talking about. */
export type Reading = { key: string; label: string; unit: Unit; value: number; floor: number };

type Finding = { cause?: string; confidence?: string; summary?: string; evidence?: string[] };

/** The parts of the incident bundle this page reads. */
export type IncidentBody = {
  at?: string;
  window?: string;
  explain?: { window?: string; at?: string; resolution?: string; findings?: Finding[] };
  events?: { kind?: string }[];
  detections?: unknown[];
};

export type Moment = {
  /** False when the daemon has nothing stored for this moment. Nothing is then compared. */
  ok: boolean;
  /** In words: why there is no data, or how fine the data is. */
  why: string;
  readings: Reading[];
  findings: Finding[];
  /** Plain-words caveats about how complete the counts are. */
  notes: string[];
};

/** The bundle holds at most this many recorder events (internal/state IncidentEvents), so a full list is a lower bound. */
export const EVENT_CAP = 500;

/**
 * Floors. A change is ranked by |B - A| / max(A, floor), and a metric whose two values are both below its
 * floor is dropped, so 0 -> 2 events or 1 ms -> 3 ms never outranks a real shift. The floors are judgement
 * calls: a few events is noise, a millisecond is below the daemon's own reporting thresholds.
 */
export const FLOORS = {
  events: 3,
  detections: 1,
  ns: 1_000_000, // 1 ms
  preemptNs: 10_000_000, // 10 ms; the daemon reports preemption only from 200 ms
  requests: 20,
  retransmits: 10,
  drops: 10,
  preemptions: 5,
  percent: 2, // percentage points
} as const;

/** A change this large is "new" or "gone" (the metric is reported on one side only) and ranks first. */
const ONE_SIDED = Number.MAX_SAFE_INTEGER;

const UNIT_NS: Record<string, number> = { s: 1e9, ms: 1e6, 'µs': 1e3, us: 1e3, ns: 1 };

/** "33.6 ms" as nanoseconds, or null when it is not in the daemon's format. */
export function parseDuration(text: string): number | null {
  const m = /^\s*([\d.]+(?:e[+-]?\d+)?)\s*(s|ms|µs|us|ns)\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n * UNIT_NS[m[2].toLowerCase()] : null;
}

const NUM = '[\\d.]+(?:e[+-]?\\d+)?';
const DUR = `${NUM} ?(?:s|ms|µs|us|ns)`;

type Pattern = { re: RegExp; read: (m: RegExpExecArray) => Omit<Reading, 'key'>[]; sum?: boolean; keys: string[] };

/**
 * The verdict's evidence lines carry the daemon's measured numbers as text (internal/state/verdict.go).
 * Each pattern reads one of those lines. A line that does not match is ignored, never guessed at, so a
 * changed wording makes a metric disappear from the table, not turn into a wrong number.
 */
const PATTERNS: Pattern[] = [
  {
    keys: ['preempted', 'preemptions', 'preempt-share'],
    re: new RegExp(`off a host CPU for (${DUR}) over (\\d+) preemptions, (\\d+)% of the time`),
    read: (m) => [
      { label: 'vCPU time lost to preemption', unit: 'ns', value: parseDuration(m[1]) ?? NaN, floor: FLOORS.preemptNs },
      { label: 'vCPU preemptions', unit: 'count', value: Number(m[2]), floor: FLOORS.preemptions },
      { label: 'share of wanted CPU time lost', unit: 'percent', value: Number(m[3]), floor: FLOORS.percent },
    ],
  },
  {
    keys: ['block-p99', 'block-requests'],
    re: new RegExp(`Block (?:read|write) p99 is up to (${DUR}) \\(slowest ${DUR}\\) across (\\d+) requests`),
    read: (m) => [
      { label: 'block p99 latency', unit: 'ns', value: parseDuration(m[1]) ?? NaN, floor: FLOORS.ns },
      { label: 'block requests', unit: 'count', value: Number(m[2]), floor: FLOORS.requests },
    ],
  },
  {
    keys: ['runq-p99'],
    re: new RegExp(`Run-queue delay p99 is up to (${DUR})`),
    read: (m) => [{ label: 'run-queue wait p99', unit: 'ns', value: parseDuration(m[1]) ?? NaN, floor: FLOORS.ns }],
  },
  {
    keys: ['exit-p99'],
    re: new RegExp(`Exit handling p99 is up to (${DUR})`),
    read: (m) => [{ label: 'KVM exit handling p99', unit: 'ns', value: parseDuration(m[1]) ?? NaN, floor: FLOORS.ns }],
  },
  {
    keys: ['retransmits'],
    re: /^(\d+) retransmits from the QEMU process/,
    read: (m) => [{ label: 'TCP retransmits from QEMU', unit: 'count', value: Number(m[1]), floor: FLOORS.retransmits }],
  },
  {
    keys: ['other-drops'],
    re: /^(\d+) packets were dropped on tap \S+ by something other than Shukra/,
    read: (m) => [{ label: 'packets dropped on the tap by another program', unit: 'count', value: Number(m[1]), floor: FLOORS.drops }],
    sum: true,
  },
  {
    keys: ['queue-full'],
    re: /^(\d+) packets were dropped on tap \S+ because its queue was full/,
    read: (m) => [{ label: 'packets dropped, tap queue full', unit: 'count', value: Number(m[1]), floor: FLOORS.drops }],
    sum: true,
  },
];

/** Numbers read out of the verdict's evidence text. Taps are summed; every other metric appears once per verdict. */
export function readEvidence(findings: Finding[]): Reading[] {
  const out = new Map<string, Reading>();
  for (const f of findings) {
    for (const line of f.evidence ?? []) {
      for (const p of PATTERNS) {
        const m = p.re.exec(line);
        if (!m) continue;
        const rs = p.read(m);
        rs.forEach((r, i) => {
          if (!Number.isFinite(r.value)) return;
          const key = p.keys[i];
          const prev = out.get(key);
          if (prev && p.sum) out.set(key, { ...prev, value: prev.value + r.value });
          else if (!prev) out.set(key, { key, ...r });
        });
      }
    }
  }
  return [...out.values()];
}

/** Counts of recorder events by kind, as readings. Detections are counted on their own, not here. */
export function eventCounts(events: { kind?: string }[]): Reading[] {
  const counts = new Map<string, number>();
  for (const e of events) {
    const k = e.kind ?? '';
    if (k === '' || k === 'detection') continue;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()].map(([k, n]) => ({ key: `event:${k}`, label: `${k} events`, unit: 'count' as const, value: n, floor: FLOORS.events }));
}

/** What one incident bundle says about its moment. A null body (not loaded or failed) has no data. */
export function readMoment(body: IncidentBody | null): Moment {
  const none = (why: string): Moment => ({ ok: false, why, readings: [], findings: [], notes: [] });
  if (body === null) return none('Nothing came back from the daemon for this moment.');
  const ex = body.explain;
  const findings = ex?.findings ?? [];
  if (!ex || ex.window === 'none') {
    return none(findings[0]?.summary || 'The daemon has no stored history for this moment, so nothing is claimed about it.');
  }
  const readings = readEvidence(findings);
  const notes: string[] = [];
  const events = body.events ?? [];
  if (events.length > 0) {
    readings.push(...eventCounts(events));
    if (events.length >= EVENT_CAP) notes.push(`The bundle holds at most ${EVENT_CAP} events, so event counts here are lower bounds.`);
  } else {
    notes.push('The flight recorder held no events for this window (it keeps a fixed number per VM, so older ones roll out). Event counts are not compared, and this is not the same as zero events.');
  }
  readings.push({ key: 'detections', label: 'detections', unit: 'count', value: (body.detections ?? []).length, floor: FLOORS.detections });
  return { ok: true, why: ex.resolution ?? '', readings, findings, notes };
}

export type Direction = 'up' | 'down' | 'same' | 'new' | 'gone';

export type Row = {
  key: string;
  label: string;
  unit: Unit;
  a: number | null;
  b: number | null;
  direction: Direction;
  /** B - A, or null when only one side has the number. */
  delta: number | null;
  /** Higher is a bigger move. One-sided rows are the highest. */
  score: number;
  /** The Change column: "+210 ms", "-4", "new at B". */
  change: string;
  /** A plain-words sentence for the row. */
  sentence: string;
};

export type Diff = {
  /** Metrics that changed or appeared or went away, biggest move first. */
  moved: Row[];
  /** Metrics present on both sides with the same value. */
  unchanged: Row[];
  /** How many metrics were dropped for being below their floor on both sides. */
  tiny: number;
};

function sig3(n: number): string {
  return String(Number(n.toPrecision(3)));
}

/** A value with its unit: "33.6 ms", "1,204", "28%". */
export function formatValue(v: number, unit: Unit): string {
  if (unit === 'percent') return `${sig3(v)}%`;
  if (unit === 'count') return Math.round(v).toLocaleString('en-US');
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${sig3(v / 1e9)} s`;
  if (abs >= 1e6) return `${sig3(v / 1e6)} ms`;
  if (abs >= 1e3) return `${sig3(v / 1e3)} µs`;
  return `${sig3(v)} ns`;
}

/** A signed change: "+210 ms", "-4", "+12 points". Zero is "no change". */
export function formatDelta(d: number, unit: Unit): string {
  if (d === 0) return 'no change';
  const sign = d > 0 ? '+' : '-';
  const abs = Math.abs(d);
  if (unit === 'percent') return `${sign}${sig3(abs)} points`;
  return `${sign}${formatValue(abs, unit)}`;
}

/** How much bigger or smaller, in words, for a value that had a non-zero baseline. */
function ratioWords(a: number, b: number): string {
  const r = b / a;
  if (r >= 2) return `${sig3(r)} times as much`;
  if (r <= 0.5 && b > 0) return `${sig3(a / b)} times less`;
  const pct = Math.round(Math.abs(r - 1) * 100);
  return `${pct}% ${r > 1 ? 'more' : 'less'}`;
}

/** The plain-words sentence for one row. */
export function sentenceFor(label: string, a: number | null, b: number | null, unit: Unit): string {
  if (a === null && b === null) return `${label}: no value on either side.`;
  if (a === null) {
    return `${label} is reported at B (${formatValue(b as number, unit)}) and not at A. The daemon reports it only above a threshold, so at A it was below that or not measured.`;
  }
  if (b === null) {
    return `${label} was reported at A (${formatValue(a, unit)}) and is not at B. The daemon reports it only above a threshold, so at B it was below that or not measured.`;
  }
  if (a === b) return `${label} is the same at both times: ${formatValue(a, unit)}.`;
  const verb = b > a ? 'rose' : 'fell';
  const head = `${label} ${verb} from ${formatValue(a, unit)} to ${formatValue(b, unit)}`;
  if (unit === 'percent') return `${head}, ${formatDelta(b - a, unit).slice(1)} ${b > a ? 'higher' : 'lower'}.`;
  if (a === 0) return `${head}. It was zero at A.`;
  if (b === 0) return `${head}: nothing at B.`;
  return `${head}, ${ratioWords(a, b)}.`;
}

function build(r: Reading | undefined, s: Reading | undefined): Row {
  const base = (r ?? s) as Reading;
  const a = r ? r.value : null;
  const b = s ? s.value : null;
  const floor = Math.max(r?.floor ?? 0, s?.floor ?? 0);
  let direction: Direction;
  let delta: number | null = null;
  let score: number;
  let change: string;
  if (a === null || b === null) {
    direction = a === null ? 'new' : 'gone';
    score = ONE_SIDED;
    change = a === null ? 'new at B' : 'gone at B';
  } else {
    delta = b - a;
    direction = delta === 0 ? 'same' : delta > 0 ? 'up' : 'down';
    score = Math.abs(delta) / Math.max(a, floor);
    change = formatDelta(delta, base.unit);
  }
  return { key: base.key, label: base.label, unit: base.unit, a, b, direction, delta, score, change, sentence: sentenceFor(base.label, a, b, base.unit) };
}

/**
 * Diffs two sets of readings. A metric on only one side stays one-sided ("new" or "gone"): it is never
 * treated as zero, because the daemon names a metric only when it is above its own reporting threshold.
 * Metrics below their floor on both sides are dropped. The rest rank by relative change, biggest first;
 * ties fall back to the larger absolute number, then the label, so the order is stable.
 */
export function diffReadings(a: Reading[], b: Reading[]): Diff {
  const am = new Map(a.map((r) => [r.key, r]));
  const bm = new Map(b.map((r) => [r.key, r]));
  const keys = [...new Set([...am.keys(), ...bm.keys()])];
  const moved: Row[] = [];
  const unchanged: Row[] = [];
  let tiny = 0;
  for (const k of keys) {
    const r = am.get(k);
    const s = bm.get(k);
    if (r && s && Math.max(r.value, s.value) < Math.max(r.floor, s.floor)) {
      tiny++;
      continue;
    }
    const row = build(r, s);
    (row.direction === 'same' ? unchanged : moved).push(row);
  }
  moved.sort((x, y) => y.score - x.score || Math.max(y.a ?? 0, y.b ?? 0) - Math.max(x.a ?? 0, x.b ?? 0) || x.label.localeCompare(y.label));
  unchanged.sort((x, y) => x.label.localeCompare(y.label));
  return { moved, unchanged, tiny };
}

const RANK: Record<string, number> = { high: 3, medium: 2, low: 1 };

/** Causes the verdict names at one moment but not the other, or at a different confidence, as sentences. */
export function findingChanges(a: Finding[], b: Finding[]): string[] {
  const real = (fs: Finding[]) => new Map(fs.filter((f) => f.cause && f.cause !== 'no_history').map((f) => [f.cause as string, f.confidence ?? '']));
  const am = real(a);
  const bm = real(b);
  const name = (c: string) => c.replace(/_/g, ' ');
  const out: string[] = [];
  for (const [c, conf] of bm) {
    const was = am.get(c);
    if (was === undefined) out.push(`New at B: ${name(c)}${conf ? ` (${conf} confidence)` : ''}.`);
    else if (was !== conf) out.push(`${name(c)} went from ${was} to ${conf} confidence${(RANK[conf] ?? 0) > (RANK[was] ?? 0) ? ', more strongly supported' : ', less strongly supported'}.`);
  }
  for (const c of am.keys()) if (!bm.has(c)) out.push(`No longer named at B: ${name(c)}.`);
  return out;
}

/** A Date as the value a datetime-local input takes, in the browser's zone: "2026-09-20T03:12". */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** The default for A: one hour before now. */
export function defaultA(now: Date): string {
  return toLocalInput(new Date(now.getTime() - 3_600_000));
}
