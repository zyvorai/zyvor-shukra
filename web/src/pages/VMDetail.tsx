// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { RoleBar } from '../components/Graphics';
import { PressureStrip } from '../components/Pressure';
import { gauges } from '../pressure';
import { explainPath } from '../explainQuery';
import { fmtBytes, fmtNs } from '../hist';
import { LIVE_MS, useAPI } from '../useAPI';

type Row = Record<string, unknown>;
type VM = {
  name: string;
  uuid?: string;
  runtime: string;
  hypervisor?: string;
  pid: number;
  taps?: string[];
  comm?: string;
  threadInfo?: { tid: number; comm?: string; role: string }[];
};
type Finding = { cause: string; confidence: string; summary: string };
type Ev = { ts: string; kind: string; message?: string; dst?: string };

/** The VM a row is about: some endpoints send the name, others the whole VM object. */
export function rowVM(row: Row): string {
  const v = row.vm;
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object' && typeof (v as { name?: unknown }).name === 'string') return (v as { name: string }).name;
  return '';
}

export function rowFor(rows: Row[] | undefined, name: string): Row | undefined {
  return (rows || []).find((r) => rowVM(r) === name);
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const ns = (v: unknown) => (num(v) > 0 ? fmtNs(num(v)) : '—');
const count = (v: unknown) => (num(v) > 0 ? num(v).toLocaleString('en-US') : '—');

export function roleCounts(info?: { role: string }[]) {
  const n = { vcpu: 0, iothread: 0, vhost: 0, other: 0 };
  for (const t of info || []) {
    if (t.role === 'vcpu' || t.role === 'iothread' || t.role === 'vhost' || t.role === 'other') n[t.role] += 1;
  }
  return n;
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="tile">
      <b>{value}</b>
      <span>{label}</span>
      {sub && <em>{sub}</em>}
    </div>
  );
}

/** Everything the console knows about one VM, on one page. Each panel links to the page with the full view. */
export default function VMDetail({ name, go }: { name: string; go: (page: string) => void }) {
  const vms = useAPI<{ vms?: VM[] }>('/api/v1/vms', { refreshMs: LIVE_MS });
  const kvm = useAPI<{ rows: Row[] }>('/api/v1/trace/kvm', { refreshMs: LIVE_MS });
  const sched = useAPI<{ rows: Row[] }>('/api/v1/trace/sched', { refreshMs: LIVE_MS });
  const block = useAPI<{ rows: Row[] }>('/api/v1/trace/block', { refreshMs: LIVE_MS });
  const mem = useAPI<{ rows: Row[] }>('/api/v1/trace/memory', { refreshMs: LIVE_MS });
  const explain = useAPI<{ findings?: Finding[]; missing?: string[] }>(explainPath(name, '60s', ''), { refreshMs: LIVE_MS });
  const rec = useAPI<{ events: Ev[] }>(`/api/v1/recorder?vm=${encodeURIComponent(name)}&window=60s`, { refreshMs: LIVE_MS });
  const det = useAPI<{ detections: { severity?: string; dst?: string; message?: string }[] }>(`/api/v1/detections?vm=${encodeURIComponent(name)}`, { refreshMs: LIVE_MS });

  const vm = (vms.data?.vms || []).find((v) => v.name === name);
  const k = rowFor(kvm.data?.rows, name);
  const s = rowFor(sched.data?.rows, name);
  const b = rowFor(block.data?.rows, name);
  const m = rowFor(mem.data?.rows, name);
  const roles = roleCounts(vm?.threadInfo);
  const findings = explain.data?.findings || [];
  const events = (rec.data?.events || []).slice(-6).reverse();
  const detections = det.data?.detections || [];
  const gone = vms.data !== null && !vm;

  return (
    <div className="vm-detail">
      <p className="crumbs">
        <button type="button" className="link" onClick={() => go('vms')}>
          Virtual machines
        </button>
        <span aria-hidden> / </span>
        <span>{name}</span>
      </p>
      {vms.err && <p className="warning">{vms.err}</p>}
      {gone && (
        <p className="warning">
          No VM named {name} in the proc scan. It may have stopped. The panels below show what the daemon still holds for that name.
        </p>
      )}
      <section className="card vm-head">
        <div>
          <p className="eyebrow">{vm?.runtime ?? 'VM'}</p>
          <h2>{name}</h2>
          <p className="uuid">{vm?.uuid ?? ''}</p>
        </div>
        <dl className="facts">
          <div><dt>Hypervisor</dt><dd>{vm?.hypervisor || '—'}</dd></div>
          <div><dt>PID</dt><dd>{vm?.pid ?? '—'}</dd></div>
          <div><dt>Process</dt><dd>{vm?.comm || '—'}</dd></div>
          <div><dt>Taps</dt><dd>{(vm?.taps || []).join(', ') || '—'}</dd></div>
          <div className="facts-wide"><dt>Threads</dt><dd><RoleBar parts={[{ label: 'vcpu', n: roles.vcpu }, { label: 'iothread', n: roles.iothread }, { label: 'vhost', n: roles.vhost }, { label: 'other', n: roles.other }]} /></dd></div>
        </dl>
      </section>

      <section className="card pressure-card">
        <p className="eyebrow">Pressure</p>
        <PressureStrip gauges={gauges({ sched: s, block: b, mem: m })} />
        <p className="hint">Levels are rules of thumb: CPU wait 1% some and 5% severe, I/O queue and memory stalls 1 ms some and 10 ms severe. The measured number is always shown.</p>
      </section>

      <div className="tiles">
        <section className="card">
          <p className="eyebrow">KVM</p>
          <div className="tile-row">
            <Tile label="exits" value={count(k?.exits)} />
            <Tile label="exit p99" value={ns(k?.exitLatencyP99Ns)} />
          </div>
          <button type="button" className="link" onClick={() => go('kvm')}>All VMs on the KVM page</button>
        </section>
        <section className="card">
          <p className="eyebrow">Scheduler</p>
          <div className="tile-row">
            <Tile label="wakeup p99" value={ns(s?.wakeupDelayP99Ns)} />
            <Tile label="vCPU preempted" value={ns(s?.vcpuPreemptedNs)} sub={num(s?.vcpuPreemptions) > 0 ? `${num(s?.vcpuPreemptions)} times` : undefined} />
          </div>
          <button type="button" className="link" onClick={() => go('contention')}>Who took the CPU</button>
        </section>
        <section className="card">
          <p className="eyebrow">Block</p>
          <div className="tile-row">
            <Tile label="read p99" value={ns(b?.readP99Ns)} sub={num(b?.readBytes) > 0 ? fmtBytes(num(b?.readBytes)) : undefined} />
            <Tile label="write p99" value={ns(b?.writeP99Ns)} sub={num(b?.writeBytes) > 0 ? fmtBytes(num(b?.writeBytes)) : undefined} />
          </div>
          <button type="button" className="link" onClick={() => go('block')}>Block latency</button>
        </section>
        <section className="card">
          <p className="eyebrow">Host memory</p>
          <div className="tile-row">
            <Tile label="reclaim stalls" value={count(m?.reclaimCount)} />
            <Tile label="OOM kills" value={String(num(m?.oomKills))} />
          </div>
          <button type="button" className="link" onClick={() => go('memory')}>Memory pressure</button>
        </section>
      </div>

      <div className="grid">
        <section className="card span2">
          <p className="eyebrow">Why it may be slow</p>
          <h3>{findings.length > 0 ? 'Where to look' : 'No finding in the last minute'}</h3>
          {findings.length === 0 && <p className="empty-state">The counters this build collects show nothing unusual for this VM.</p>}
          <ol className="findings">
            {findings.map((f) => (
              <li key={f.cause}>
                <strong>{f.cause.replace(/_/g, ' ')}</strong>
                <span className={`severity-badge conf-${f.confidence}`}>{f.confidence} confidence</span>
                <p>{f.summary}</p>
              </li>
            ))}
          </ol>
          <button type="button" className="link" onClick={() => go('explain')}>Open Explain</button>
        </section>
        <section className="card">
          <p className="eyebrow">Detections</p>
          <h3>{detections.length} on this VM</h3>
          {detections.length === 0 && <p className="empty-state">None.</p>}
          <ul className="detections">
            {detections.slice(0, 5).map((d, i) => (
              <li key={(d.dst ?? '') + i}>
                <span className={`severity-badge ${d.severity || 'info'}`}>{d.severity || 'info'}</span>
                {d.dst} {d.message}
              </li>
            ))}
          </ul>
          <button type="button" className="link" onClick={() => go('detections')}>All detections</button>
        </section>
        <section className="card span3">
          <p className="eyebrow">Flight recorder</p>
          <h3>The last minute</h3>
          {events.length === 0 && <p className="empty-state">No events in this window.</p>}
          <ol className="timeline">
            {events.map((e, i) => (
              <li key={e.ts + e.kind + i}>
                <time>{e.ts}</time>
                <strong>{e.kind}</strong>
                <span>{e.message || e.dst || ''}</span>
                <em />
              </li>
            ))}
          </ol>
          <button type="button" className="link" onClick={() => go('recorder')}>Replay in the recorder</button>
        </section>
      </div>
    </div>
  );
}
