// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { CountUp, OrbitGraphic, Ring } from '../components/Graphics';
import { fixtureMode } from '../fixtures';
import { LIVE_MS, useAPI } from '../useAPI';

type Status = {
  vms: number;
  programsAttached: number;
  programsTotal: number;
  detections: number;
  mode: string;
  summary: string;
};

export default function Overview() {
  const { data, err } = useAPI<Status>('/api/v1/status', { refreshMs: LIVE_MS });
  const programs = useAPI<{ programs: { name: string; status: string }[] }>('/api/v1/programs', { refreshMs: LIVE_MS });
  const vms = useAPI<{ vms?: { name: string }[] }>('/api/v1/vms', { refreshMs: LIVE_MS });
  const tapKnown = Boolean(programs.data);
  const tapAttached = programs.data?.programs.some((p) => p.name === 'tap' && p.status === 'attached') ?? false;
  return (
    <div>
      <header className="hero hero-split">
        <div>
          <p className="eyebrow">SHUKRA · ZYVOR</p>
          <h1>Every VM, from outside.</h1>
          <p>eBPF-powered runtime intelligence and security for KVM. Observe, protect, and explain every workload from the host, with no agent in the guest.</p>
        </div>
        <OrbitGraphic names={(vms.data?.vms || []).map((v) => v.name)} />
      </header>
      <div className="grid reveal">
      {fixtureMode && <p className="warning span3">Fixture data. shukrad is not attached. Counters on the other pages are sample rows, not a live hypervisor.</p>}
      <section className="card span2">
        <p className="eyebrow">SHUKRA</p>
        <h3>No agent inside the VM.</h3>
        <p>Root is the hypervisor. Identity comes from the host: the QEMU command line, or FluxVM's store. Host connections are the VMM's own; the guest's are seen on its tap when the tap program is attached.</p>
        <div className="metrics">
          <div><b><CountUp value={data?.vms} /></b><span>virtual machines</span></div>
          <div><b>{data ? <><CountUp value={data.programsAttached} />/{data.programsTotal}</> : '—'}</b><span>programs attached</span></div>
          <div><b><CountUp value={data?.detections} /></b><span>detections</span></div>
          <div><b>{data?.mode ?? '—'}</b><span>mode</span></div>
        </div>
        {data && data.programsTotal > 0 && (
          <div className="ring-row">
            <Ring share={data.programsAttached / data.programsTotal} label={`${data.programsAttached}/${data.programsTotal}`} sub="eBPF programs attached" />
            <p className="ring-note">
              {data.programsAttached === data.programsTotal
                ? 'Every program is attached.'
                : `${data.programsTotal - data.programsAttached} not attached. A missing one does not stop the others; the Programs page says which.`}
            </p>
          </div>
        )}
        {err && <p className="warning">{err}</p>}
      </section>
      <section className="card">
        <p className="eyebrow">BOUNDARY</p>
        <h3>What this build will not say</h3>
        <p className="missing">CPU steal as the guest counts it is not measured. The host&apos;s view of it, vCPU preemption, is on the Scheduler page.</p>
        {tapKnown && !tapAttached && <p className="missing">Guest traffic is not measured: the tap program is not attached to any VM.</p>}
        <p className="missing">In-guest process identity is not measured.</p>
        {data?.summary && <p>{data.summary}</p>}
      </section>
    </div>
    </div>
  );
}
