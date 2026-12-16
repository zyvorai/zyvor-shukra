// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/**
 * Offline sample data for the incident timeline. The other fixtures use one fixed date, which would
 * fall outside every window, so these are placed relative to the moment of the request. The page adds
 * timeline=1 to its requests (the daemon ignores it) to reach this.
 */
// One clock per page load, so the same event has the same time in every endpoint, as it does from a real daemon.
const LOADED_AT = Date.now();

export function timelineFixture(url: URL): unknown {
  const t = LOADED_AT;
  const ago = (min: number) => new Date(t - min * 60_000).toISOString();
  const ev = (kind: string, min: number, vm: string, more: Record<string, unknown> = {}) => ({ product: 'shukra', kind, ts: ago(min), vm: { name: vm }, attribution: 'qemu-process', guest_attributed: false, ...more });
  const events = [
    ev('detection', 42, 'payment-prod-03', { rule: 'unexpected-egress', severity: 'high', message: 'unexpected-egress destination 185.1.2.3' }),
    ev('tcp_retransmit', 41.9, 'payment-prod-03', { dst: '10.0.4.20', dport: 2049 }),
    ev('tcp_retransmit', 41.8, 'payment-prod-03', { dst: '10.0.4.20', dport: 2049 }),
    ev('reclaim_stall', 25, 'api-01', { latency_ns: 18_000_000 }),
    ev('oom_kill', 9, 'api-01', { message: 'The host killed the VMM process.' }),
    ev('detection', 6, 'redis-01', { rule: 'crypto-pool', severity: 'high', message: 'crypto-pool: guest looked up pool.nanopool.org' }),
    ev('detection', 3, 'redis-01', { rule: 'baseline-forgotten', severity: 'low', message: "redis-01's learned baseline was forgotten by ops: it is learning again from now" }),
  ];
  switch (url.pathname) {
    case '/api/v1/events':
      return { seq: events.length, events };
    case '/api/v1/detections':
      return { detections: events.filter((e) => e.kind === 'detection') };
    case '/api/v1/recorder':
      return { window: '24h0m0s', events };
    case '/api/v1/isolations':
      return {
        isolations: [
          { vm: 'redis-01', enforcement: 'tcx', applied: true, reason: 'crypto-pool', audit: { ts: ago(5), actor: 'ops', action: 'isolate', vm: 'redis-01', result: 'applied' } },
          { vm: 'redis-01', enforcement: 'tcx', applied: true, reason: '', audit: { ts: ago(2), actor: 'ops', action: 'release', vm: 'redis-01', result: 'applied' } },
        ],
      };
    case '/api/v1/actions':
      return { enabled: true, pending: 0, actions: [{ id: 'a-1', vm: 'redis-01', response: 'contain-miner', mode: 'propose', rule: 'crypto-pool', severity: 'high', message: 'm', created: ago(5.5), status: 'executed', decided: ago(5), decidedBy: 'ops' }] };
    case '/api/v1/policy':
      return { enabled: true, persisted: false, policies: [{ vm: 'payment-prod-03', mode: 'audit', allow: ['10.0.0.0/24', '10.0.4.0/24'], source: 'baseline', by: 'ops', applied: ago(30), op: 'apply', present: true, taps: [] }], orphans: [] };
    case '/api/v1/trace/memory':
      return { note: 'Direct reclaim and OOM kills of the VMM process, not the guest\'s own memory.', rows: [{ vm: 'api-01', reclaimCount: 3, reclaimNs: 54_000_000, reclaimP99Ns: 18_000_000, oomKills: 2, measured: true }] };
    default:
      throw new Error('no timeline fixture for ' + url.pathname);
  }
}
