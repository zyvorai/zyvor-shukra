// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

// The read-only "what would isolating this VM cut" preview. It compares the destinations a VM talked
// to recently with the management allow list. Kept apart from the page so it can be tested without a DOM.
//
// What the tap program judges (bpf/tap.bpf.c): on an isolated tap every IPv4 and IPv6 packet, in both
// directions, is dropped unless its peer (the destination of what the guest sends, the source of what it
// receives) is inside the allow list. ARP and IPv6 neighbour discovery always pass. Any other protocol
// is dropped. The preview mirrors the peer rule; it never talks to the daemon except to read.

import { inVM, vmOf, type Ev } from './eventView';

type Addr = { v6: boolean; bytes: number[] };

/** Parses an IPv4 or IPv6 address. IPv4-mapped IPv6 (::ffff:a.b.c.d) becomes IPv4, as the daemon does. Malformed input gives null. */
export function parseAddr(text: string): Addr | null {
  const s = text.trim();
  if (s === '' || s.includes('%')) return null;
  const v4 = parseV4(s);
  if (v4) return { v6: false, bytes: v4 };
  const v6 = parseV6(s);
  if (!v6) return null;
  const mapped = v6.slice(0, 10).every((b) => b === 0) && v6[10] === 0xff && v6[11] === 0xff;
  return mapped ? { v6: false, bytes: v6.slice(12) } : { v6: true, bytes: v6 };
}

function parseV4(s: string): number[] | null {
  const parts = s.split('.');
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    out.push(n);
  }
  return out;
}

function parseV6(s: string): number[] | null {
  if (!/^[0-9a-fA-F:.]+$/.test(s)) return null;
  let head = s;
  let tail: number[] = [];
  // A trailing dotted quad stands for the last two groups.
  const dot = s.lastIndexOf(':');
  if (s.includes('.')) {
    const q = parseV4(s.slice(dot + 1));
    if (!q) return null;
    tail = q;
    head = s.slice(0, dot + 1);
    if (!head.endsWith('::')) head = head.slice(0, -1);
  }
  const want = 16 - tail.length;
  const halves = head.split('::');
  if (halves.length > 2) return null;
  const groups = (h: string): number[] | null => {
    if (h === '') return [];
    const out: number[] = [];
    for (const g of h.split(':')) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
      const n = parseInt(g, 16);
      out.push(n >> 8, n & 0xff);
    }
    return out;
  };
  const a = groups(halves[0]);
  if (!a) return null;
  if (halves.length === 1) {
    const all = [...a, ...tail];
    return all.length === 16 && a.length === want ? all : null;
  }
  const b = groups(halves[1]);
  if (!b) return null;
  const fill = want - a.length - b.length;
  if (fill < 2) return null; // "::" stands for at least one group
  return [...a, ...new Array<number>(fill).fill(0), ...b, ...tail];
}

/**
 * Whether the address is inside the CIDR. A bare address counts as a /32 or /128. An IPv4 address is
 * never inside an IPv6 prefix and the other way round, except that IPv4-mapped IPv6 is treated as IPv4
 * on both sides. Anything malformed, on either side, is not covered.
 */
export function cidrContains(cidr: string, addr: string): boolean {
  const a = parseAddr(addr);
  if (!a) return false;
  const text = cidr.trim();
  const slash = text.indexOf('/');
  const base = slash < 0 ? text : text.slice(0, slash);
  const p = parseAddr(base);
  if (!p || p.v6 !== a.v6) return false;
  const mappedPrefix = !p.v6 && /:/.test(base);
  const max = p.v6 ? 128 : 32;
  let bits = max;
  if (slash >= 0) {
    const n = text.slice(slash + 1);
    if (!/^\d{1,3}$/.test(n)) return false;
    bits = Number(n);
    // A mapped prefix counts its 96 leading bits too: ::ffff:10.0.0.0/104 is 10.0.0.0/8.
    if (mappedPrefix) {
      if (bits < 96) return false;
      bits -= 96;
    }
  } else if (mappedPrefix) {
    bits = 32;
  }
  if (bits > max) return false;
  for (let i = 0; i < p.bytes.length && bits > 0; i++, bits -= 8) {
    const keep = bits >= 8 ? 0xff : (0xff << (8 - bits)) & 0xff;
    if ((p.bytes[i] & keep) !== (a.bytes[i] & keep)) return false;
  }
  return true;
}

/** Whether any entry of the allow list covers the address. An empty list covers nothing. */
export function covered(allowList: string[], addr: string): boolean {
  return allowList.some((c) => cidrContains(c, addr));
}

export type Peer = {
  /** The address on the other end of the VM's traffic. */
  addr: string;
  /** Distinct recent events with this peer. */
  count: number;
  ports: number[];
  /** DNS names and TLS server names seen with it. */
  names: string[];
  /** The newest event time, as the daemon wrote it. */
  last: string;
};

export type Preview = {
  /** Would be dropped: not in the allow list. Biggest first. */
  cut: Peer[];
  /** Would keep working: in the allow list. Biggest first. */
  kept: Peer[];
  cutEvents: number;
  keptEvents: number;
  /** Events left out because they are not the VM's own packets (host processes, the VMM) or had no readable peer. */
  ignored: number;
};

/** The other end of a guest packet event: the source of what came in, the destination of everything else. '' if none. */
export function peerOf(e: Ev): string {
  const kind = String(e.kind ?? '');
  if (!kind.startsWith('guest_')) return '';
  const v = kind === 'guest_inbound' ? e.src : e.dst;
  return typeof v === 'string' ? v : '';
}

/**
 * Sorts the events of one VM into destinations the allow list covers and ones it does not. Only events
 * seen on the VM's tap count, since only those are the packets isolation judges. Events that
 * repeat exactly (same time, kind, endpoints and port) count once. An unreadable peer is not covered.
 */
export function classify(events: Ev[], allowList: string[], vm = ''): Preview {
  const seen = new Set<string>();
  const byAddr = new Map<string, Peer>();
  let ignored = 0;
  for (const e of events) {
    const peer = peerOf(e);
    if (vmOf(e) === '' || !inVM(e, vm) || peer === '' || e.guest_attributed === false) {
      ignored++;
      continue;
    }
    const key = [e.ts, e.kind, e.src, e.dst, e.dport].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    const parsed = parseAddr(peer);
    const addr = parsed ? peer.trim().toLowerCase() : peer.trim();
    let g = byAddr.get(addr);
    if (!g) {
      g = { addr, count: 0, ports: [], names: [], last: '' };
      byAddr.set(addr, g);
    }
    g.count++;
    const port = Number(e.dport);
    if (Number.isInteger(port) && port > 0 && !g.ports.includes(port)) g.ports.push(port);
    for (const n of [e.dns_name, e.sni]) if (typeof n === 'string' && n !== '' && !g.names.includes(n)) g.names.push(n);
    if (String(e.ts ?? '') > g.last) g.last = String(e.ts ?? '');
  }
  const order = (a: Peer, b: Peer) => b.count - a.count || a.addr.localeCompare(b.addr);
  const cut: Peer[] = [];
  const kept: Peer[] = [];
  for (const g of byAddr.values()) {
    g.ports.sort((a, b) => a - b);
    (covered(allowList, g.addr) ? kept : cut).push(g);
  }
  cut.sort(order);
  kept.sort(order);
  const sum = (l: Peer[]) => l.reduce((n, g) => n + g.count, 0);
  return { cut, kept, cutEvents: sum(cut), keptEvents: sum(kept), ignored };
}

/** At most n ports as text, with how many were left out. */
export function portsText(ports: number[], n = 4): string {
  if (ports.length === 0) return '';
  const shown = ports.slice(0, n).join(', ');
  return ports.length > n ? `${shown} and ${ports.length - n} more` : shown;
}

/** What isolation does to packets, and what the preview cannot see. Plain text, so a test can pin it. */
export const PACKET_RULES =
  'Isolation works on the VM tap, on every IPv4 and IPv6 packet in both directions. A packet is kept only if the address on its other end is in the allow list. ARP and IPv6 neighbour discovery always pass, because the guest needs them to reach an allowed address at all. Any other protocol is dropped.';

export const PREVIEW_LIMIT =
  'This preview is built from the events the daemon kept recently, not from a live packet capture. A destination the VM did not contact recently is not listed, and one that is listed may no longer be in use.';
