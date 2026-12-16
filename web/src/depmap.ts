// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/**
 * The dependency map: which VM connects to which network or site, and how often. Everything here is a pure
 * function of the events the daemon returned, so it can be tested without a page.
 *
 * Honesty rule: an edge is the guest's only when the event was seen on the VM's tap and says
 * guest_attributed. Anything else (the QEMU process's own connects) is a host edge and is drawn dashed.
 */

export type Ev = Record<string, unknown>;

export type GroupKind = 'net' | 'name' | 'unknown' | 'more';
export type Group = { key: string; kind: GroupKind; label: string };

/** Whether an edge is new to the VM's learned baseline. 'unknown' means there is nothing to compare with. */
export type Status = 'new' | 'known' | 'unknown';

export type Edge = {
  id: string;
  vm: string;
  group: Group;
  /** True only for events seen on the VM's tap that are guest_attributed. False is the VMM's own. */
  guest: boolean;
  /** Connections plus lookups: what the line thickness shows. */
  count: number;
  connects: number;
  lookups: number;
  /** Connection attempts that isolation dropped (the event's blocked flag). */
  blocked: number;
  ports: number[];
  status: Status;
};

/** What a VM has learned, split by the two kinds the map can compare with. */
export type BaselineIndex = { destination: Set<string>; dns: Set<string>; total: number };
export type LearnedItem = { kind: string; item: string };

export function baselineIndex(items: LearnedItem[] | undefined): BaselineIndex | undefined {
  if (!items) return undefined;
  const idx: BaselineIndex = { destination: new Set(), dns: new Set(), total: 0 };
  for (const i of items) {
    if (i.kind === 'destination') idx.destination.add(i.item);
    else if (i.kind === 'dns-suffix') idx.dns.add(i.item);
    else continue;
    idx.total++;
  }
  return idx;
}

// ---- grouping ---------------------------------------------------------------------------------------

function parseV4(s: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const o = m.slice(1).map(Number);
  return o.every((n) => n <= 255) ? o : null;
}

function parseV6(s: string): number[] | null {
  if (!/^[0-9a-f:.]+$/i.test(s) || !s.includes(':')) return null;
  let v4: number[] | null = null;
  let t = s;
  const lastColon = t.lastIndexOf(':');
  if (t.slice(lastColon + 1).includes('.')) {
    v4 = parseV4(t.slice(lastColon + 1));
    if (!v4) return null;
    t = t.slice(0, lastColon + 1) + '0:0';
  }
  const halves = t.split('::');
  if (halves.length > 2) return null;
  const part = (h: string) => (h === '' ? [] : h.split(':'));
  const head = part(halves[0]);
  const tail = halves.length === 2 ? part(halves[1]) : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 ? fill !== 0 : fill < 1) return null;
  const all = [...head, ...Array<string>(halves.length === 2 ? fill : 0).fill('0'), ...tail];
  if (all.length !== 8 || !all.every((h) => /^[0-9a-f]{1,4}$/i.test(h))) return null;
  const n = all.map((h) => parseInt(h, 16));
  if (v4) {
    n[6] = (v4[0] << 8) | v4[1];
    n[7] = (v4[2] << 8) | v4[3];
  }
  return n;
}

function formatV6(n: number[]): string {
  let best = -1;
  let bestLen = 0;
  for (let i = 0; i < 8; ) {
    if (n[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && n[j] === 0) j++;
    if (j - i > bestLen) {
      best = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = (xs: number[]) => xs.map((x) => x.toString(16)).join(':');
  if (bestLen < 2) return hex(n);
  return `${hex(n.slice(0, best))}::${hex(n.slice(best + bestLen))}`;
}

/**
 * The network an address belongs to, the same way the baseline learns it: the /24 of an IPv4 address and the
 * /64 of an IPv6 address (an IPv4-mapped one counts as IPv4). '' when it is not an address.
 */
export function prefixOf(addr: string): string {
  let s = addr.trim().replace(/^\[|\]$/g, '');
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  const v4 = parseV4(s);
  if (v4) return `${v4[0]}.${v4[1]}.${v4[2]}.0/24`;
  const v6 = parseV6(s);
  if (!v6) return '';
  if (v6.slice(0, 5).every((x) => x === 0) && v6[5] === 0xffff) return `${v6[6] >> 8}.${v6[6] & 255}.${v6[7] >> 8}.0/24`;
  return `${formatV6([...v6.slice(0, 4), 0, 0, 0, 0])}/64`;
}

const TWO_LABEL = new Set(
  (
    'co.uk org.uk ac.uk gov.uk me.uk ltd.uk plc.uk net.uk sch.uk com.au net.au org.au edu.au gov.au co.nz org.nz govt.nz ac.nz net.nz ' +
    'co.jp or.jp ne.jp ac.jp go.jp co.kr or.kr go.kr ac.kr com.br net.br org.br gov.br com.cn net.cn org.cn gov.cn edu.cn com.hk org.hk ' +
    'com.sg edu.sg com.tw org.tw com.mx com.ar com.co com.pe com.tr com.ua co.in net.in org.in ac.in gov.in co.id co.th co.za org.za ' +
    'co.il org.il com.eg com.ng co.ke'
  ).split(' '),
);

/** The part of a DNS name a person would call the site, as the baseline learns it: www.api.example.com is example.com. */
export function registrable(name: string): string {
  const n = name.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
  if (n === '') return '';
  const labels = n.split('.');
  const len = labels.length;
  if (len >= 2 && labels[len - 1] === 'arpa') {
    if (labels[len - 2] === 'in-addr') return 'in-addr.arpa';
    if (labels[len - 2] === 'ip6') return 'ip6.arpa';
  }
  if (len === 1) return n;
  const keep = len >= 3 && TWO_LABEL.has(labels.slice(-2).join('.')) ? 3 : 2;
  return labels.slice(-keep).join('.');
}

const UNKNOWN_GROUP: Group = { key: 'unknown', kind: 'unknown', label: 'unknown destination' };

function netGroup(dst: unknown): Group {
  const p = typeof dst === 'string' ? prefixOf(dst) : '';
  return p === '' ? UNKNOWN_GROUP : { key: `net:${p}`, kind: 'net', label: p };
}

function nameGroup(name: string): Group {
  const r = registrable(name);
  return r === '' ? UNKNOWN_GROUP : { key: `name:${r}`, kind: 'name', label: r };
}

const CONNECT_KINDS = new Set(['guest_connect', 'guest_flow', 'guest_tls', 'tcp_connect']);

/**
 * What one event says about where a VM reaches, or null when it is not an outbound edge. A DNS lookup and a
 * TLS hello name a site, so they group by name; a connect groups by network. Inbound connections, retransmits
 * and everything else are not edges.
 */
export function classify(e: Ev): { vm: string; group: Group; guest: boolean; lookup: boolean; port: number; blocked: boolean } | null {
  const vm = (e.vm as { name?: string } | undefined)?.name ?? '';
  if (vm === '') return null;
  const kind = String(e.kind ?? '');
  const str = (k: string) => (typeof e[k] === 'string' ? (e[k] as string) : '');
  let group: Group;
  let lookup = false;
  if (kind === 'guest_dns') {
    if (str('dns_name') === '') return null;
    group = nameGroup(str('dns_name'));
    lookup = true;
  } else if (CONNECT_KINDS.has(kind)) {
    group = kind === 'guest_tls' && str('sni') !== '' ? nameGroup(str('sni')) : netGroup(e.dst);
  } else {
    return null;
  }
  // The guest's only when the kind is a tap kind AND the event says so. A mismatch is shown as the host's.
  const guest = kind.startsWith('guest_') && e.guest_attributed === true;
  const port = lookup ? 0 : Number(e.dport) || 0;
  return { vm, group, guest, lookup, port, blocked: e.blocked === true };
}

// ---- edges ------------------------------------------------------------------------------------------

function statusOf(group: Group, guest: boolean, base: BaselineIndex | undefined): Status {
  // The baseline is learned from the guest's traffic, so it says nothing about the VMM's own connects.
  if (!guest || !base || base.total === 0) return 'unknown';
  if (group.kind === 'net') return base.destination.has(group.label) ? 'known' : 'new';
  if (group.kind === 'name') return base.dns.has(group.label) ? 'known' : 'new';
  return 'unknown';
}

/** Folds events into one edge per VM, destination group and source (guest or host). Sorted, so it is stable. */
export function buildEdges(events: Ev[], baselines: Record<string, BaselineIndex | undefined> = {}): Edge[] {
  const acc = new Map<string, Edge & { portCount: Map<number, number> }>();
  for (const e of events) {
    const c = classify(e);
    if (!c) continue;
    const id = `${c.vm}|${c.group.key}|${c.guest ? 'guest' : 'host'}`;
    let edge = acc.get(id);
    if (!edge) {
      edge = { id, vm: c.vm, group: c.group, guest: c.guest, count: 0, connects: 0, lookups: 0, blocked: 0, ports: [], status: statusOf(c.group, c.guest, baselines[c.vm]), portCount: new Map() };
      acc.set(id, edge);
    }
    edge.count++;
    if (c.lookup) edge.lookups++;
    else edge.connects++;
    if (c.blocked) edge.blocked++;
    if (c.port > 0) edge.portCount.set(c.port, (edge.portCount.get(c.port) ?? 0) + 1);
  }
  const out: Edge[] = [];
  for (const { portCount, ...edge } of acc.values()) {
    edge.ports = [...portCount.entries()]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, 3)
      .map(([p]) => p)
      .sort((a, b) => a - b);
    out.push(edge);
  }
  return out.sort((a, b) => a.vm.localeCompare(b.vm) || a.group.label.localeCompare(b.group.label) || Number(b.guest) - Number(a.guest));
}

/** Events with no VM (host processes such as k3s) are left out of the map; this says how many. */
export function countUnattached(events: Ev[]): number {
  return events.filter((e) => CONNECT_KINDS.has(String(e.kind)) && ((e.vm as { name?: string } | undefined)?.name ?? '') === '').length;
}

export type Filter = { vm: string; newOnly: boolean };

export function filterEdges(edges: Edge[], f: Filter): Edge[] {
  return edges.filter((e) => (f.vm === '' || e.vm === f.vm) && (!f.newOnly || e.status === 'new'));
}

// ---- graph ------------------------------------------------------------------------------------------

export const MORE_KEY = '__more__';
export type GroupNode = Group & { count: number; flagged: boolean };
export type Graph = { vms: string[]; groups: GroupNode[]; edges: Edge[]; hidden: number };

const flaggedEdge = (e: Edge) => e.status === 'new' || e.blocked > 0;

/**
 * Keeps at most maxGroups destination groups and folds the rest into one "+N more" node. Groups with a new
 * or dropped edge are kept first, so the cap hides the quiet ones. Groups are listed by name so the order
 * does not jump when counts change.
 */
export function buildGraph(edges: Edge[], vmNames: string[], maxGroups = 12): Graph {
  const totals = new Map<string, GroupNode>();
  for (const e of edges) {
    const g = totals.get(e.group.key) ?? { ...e.group, count: 0, flagged: false };
    g.count += e.count;
    g.flagged = g.flagged || flaggedEdge(e);
    totals.set(e.group.key, g);
  }
  const ranked = [...totals.values()].sort((a, b) => Number(b.flagged) - Number(a.flagged) || b.count - a.count || a.key.localeCompare(b.key));
  const cap = Math.max(1, maxGroups);
  const keep = ranked.length > cap ? ranked.slice(0, cap - 1) : ranked;
  const keepKeys = new Set(keep.map((g) => g.key));
  const hidden = ranked.length - keep.length;
  const groups = [...keep].sort((a, b) => a.label.localeCompare(b.label));
  let shown = edges;
  if (hidden > 0) {
    const more: GroupNode = { key: MORE_KEY, kind: 'more', label: `+${hidden} more`, count: 0, flagged: false };
    const folded = new Map<string, Edge>();
    shown = [];
    for (const e of edges) {
      if (keepKeys.has(e.group.key)) {
        shown.push(e);
        continue;
      }
      const id = `${e.vm}|${MORE_KEY}|${e.guest ? 'guest' : 'host'}`;
      const f = folded.get(id) ?? { id, vm: e.vm, group: more, guest: e.guest, count: 0, connects: 0, lookups: 0, blocked: 0, ports: [], status: 'known' as Status };
      f.count += e.count;
      f.connects += e.connects;
      f.lookups += e.lookups;
      f.blocked += e.blocked;
      f.status = f.status === 'new' || e.status === 'new' ? 'new' : f.status === 'unknown' || e.status === 'unknown' ? 'unknown' : 'known';
      folded.set(id, f);
      more.count += e.count;
      more.flagged = more.flagged || flaggedEdge(e);
    }
    shown = [...shown, ...folded.values()];
    groups.push(more);
  }
  const vms = [...new Set([...vmNames, ...edges.map((e) => e.vm)])].sort((a, b) => a.localeCompare(b));
  return { vms, groups, edges: shown, hidden };
}

// ---- thickness and layout ---------------------------------------------------------------------------

export const MIN_WIDTH = 1.5;
export const MAX_WIDTH = 8;

/** Line thickness for a count, on a log scale so one busy edge does not flatten the rest. */
export function edgeWidth(count: number, max: number): number {
  if (!(count > 0) || !(max > 0)) return MIN_WIDTH;
  const t = Math.min(1, Math.log1p(count) / Math.log1p(max));
  return Math.round((MIN_WIDTH + (MAX_WIDTH - MIN_WIDTH) * t) * 100) / 100;
}

export type Placed = { key: string; label: string; x: number; y: number };
export type PlacedEdge = { id: string; d: string; mx: number; my: number; width: number };
export type Layout = { width: number; height: number; vms: Placed[]; groups: Placed[]; edges: PlacedEdge[] };

export const LAYOUT = { width: 960, vmX: 250, groupX: 710, rowGap: 46, pad: 34 };

/** Cuts a label to max characters. */
export function clip(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, Math.max(1, max - 3))}...`;
}

/**
 * VMs in a left column and destination groups in a right column, each centred on the same middle line, with
 * every edge a curve between them. Positions depend only on the input order, so the same input draws the same
 * picture. A guest edge and a host edge between the same two nodes are nudged apart so both can be seen.
 */
export function layoutGraph(g: Graph): Layout {
  const { width, vmX, groupX, rowGap, pad } = LAYOUT;
  const rows = Math.max(g.vms.length, g.groups.length, 1);
  const height = pad * 2 + (rows - 1) * rowGap;
  const mid = height / 2;
  const column = (n: number, i: number) => mid + (i - (n - 1) / 2) * rowGap;
  const vms = g.vms.map((name, i) => ({ key: name, label: name, x: vmX, y: column(g.vms.length, i) }));
  const groups = g.groups.map((n, i) => ({ key: n.key, label: n.label, x: groupX, y: column(g.groups.length, i) }));
  const vy = new Map(vms.map((p) => [p.key, p.y]));
  const gy = new Map(groups.map((p) => [p.key, p.y]));
  const max = g.edges.reduce((m, e) => Math.max(m, e.count), 0);
  const pairs = new Map<string, number>();
  for (const e of g.edges) pairs.set(`${e.vm}|${e.group.key}`, (pairs.get(`${e.vm}|${e.group.key}`) ?? 0) + 1);
  const seen = new Map<string, number>();
  const edges: PlacedEdge[] = [];
  for (const e of g.edges) {
    const y1 = vy.get(e.vm);
    const y2 = gy.get(e.group.key);
    if (y1 === undefined || y2 === undefined) continue;
    const pk = `${e.vm}|${e.group.key}`;
    const i = seen.get(pk) ?? 0;
    seen.set(pk, i + 1);
    const nudge = ((i - ((pairs.get(pk) ?? 1) - 1) / 2) * 10);
    const a = y1 + nudge;
    const b = y2 + nudge;
    const mx = (vmX + groupX) / 2;
    edges.push({ id: e.id, d: `M ${vmX} ${a} C ${mx} ${a}, ${mx} ${b}, ${groupX} ${b}`, mx, my: (a + b) / 2, width: edgeWidth(e.count, max) });
  }
  return { width, height, vms, groups, edges };
}
