// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useMemo, useState } from 'react';
import TimelineChart, { Detail, Legend } from '../components/TimelineChart';
import { LIVE_MS, useAPI } from '../useAPI';
import {
  buildTimeline,
  collectMarks,
  DEFAULT_WINDOW,
  memoryNotes,
  WINDOWS,
  windowById,
  type DaemonAction,
  type DaemonEvent,
  type DaemonIsolation,
  type DaemonMemory,
  type DaemonPolicy,
} from '../timeline';

// timeline=1 is ignored by the daemon. It only tells the offline fixtures to draw times relative to now.
const Q = 'timeline=1';

export default function Timeline() {
  const [win, setWin] = useState(DEFAULT_WINDOW);
  const [selected, setSelected] = useState('');
  const choice = windowById(win);
  const events = useAPI<{ events?: DaemonEvent[] }>(`/api/v1/events?${Q}`, { refreshMs: LIVE_MS });
  const detections = useAPI<{ detections?: DaemonEvent[] }>(`/api/v1/detections?${Q}`, { refreshMs: LIVE_MS });
  const recorder = useAPI<{ events?: DaemonEvent[] }>(`/api/v1/recorder?window=24h&${Q}`, { refreshMs: LIVE_MS });
  const isolations = useAPI<{ isolations?: DaemonIsolation[] }>(`/api/v1/isolations?${Q}`, { refreshMs: LIVE_MS });
  const actions = useAPI<{ actions?: DaemonAction[] }>(`/api/v1/actions?all=1&${Q}`, { refreshMs: LIVE_MS });
  const policy = useAPI<{ policies?: DaemonPolicy[] }>(`/api/v1/policy?${Q}`, { refreshMs: LIVE_MS });
  const memory = useAPI<{ rows?: DaemonMemory[] }>(`/api/v1/trace/memory?${Q}`, { refreshMs: LIVE_MS });
  const vms = useAPI<{ vms?: { name: string }[] }>('/api/v1/vms', { refreshMs: LIVE_MS });

  // The axis ends at "now", which moves while the page is open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), LIVE_MS);
    return () => window.clearInterval(t);
  }, []);

  const collected = useMemo(
    () => collectMarks({ events: events.data?.events, detections: detections.data?.detections, recorder: recorder.data?.events, isolations: isolations.data?.isolations, actions: actions.data?.actions, policies: policy.data?.policies }),
    [events.data, detections.data, recorder.data, isolations.data, actions.data, policy.data],
  );
  const known = useMemo(() => (vms.data?.vms ?? []).map((v) => v.name), [vms.data]);
  const tl = useMemo(() => buildTimeline({ marks: collected.marks, known, now, windowMs: choice.ms }), [collected.marks, known, now, choice.ms]);
  const notes = useMemo(() => memoryNotes(memory.data?.rows ?? [], collected.marks), [memory.data, collected.marks]);

  const errs = [
    ['events', events.err],
    ['detections', detections.err],
    ['recorder', recorder.err],
    ['isolations', isolations.err],
    ['actions', actions.err],
    ['egress policy', policy.err],
    ['memory', memory.err],
    ['VM list', vms.err],
  ].filter(([, e]) => e !== '');

  const picked = useMemo(() => {
    for (const lane of tl.lanes) for (const c of lane.clusters) if (c.id === selected) return { c, vm: lane.vm };
    return null;
  }, [tl, selected]);
  const inWindow = tl.lanes.reduce((n, l) => n + l.count, 0);

  return (
    <div>
      <div className="toolbar" role="group" aria-label="Time window">
        {WINDOWS.map((w) => (
          <button key={w.id} type="button" className={w.id === win ? 'primary' : ''} aria-pressed={w.id === win} onClick={() => { setWin(w.id); setSelected(''); }}>
            {w.label}
          </button>
        ))}
      </div>
      {errs.map(([what, e]) => (
        <p key={what} className="warning">Could not read {what}: {e}</p>
      ))}
      <section className="card">
        <p className="eyebrow">INCIDENT TIMELINE</p>
        <h3>
          {choice.label}: {inWindow} {inWindow === 1 ? 'mark' : 'marks'}
        </h3>
        <p className="tl-sum" role="status">
          {tl.outside > 0 ? `${tl.outside} older ${tl.outside === 1 ? 'mark is' : 'marks are'} outside this window. ` : ''}
          {collected.skipped > 0 ? `${collected.skipped} ${collected.skipped === 1 ? 'record was' : 'records were'} left out because it had no usable time.` : ''}
        </p>
        {tl.lanes.length === 0 ? <p className="empty-state">No virtual machines and no marks yet.</p> : <TimelineChart timeline={tl} selected={selected} onSelect={setSelected} />}
        <Legend />
        <Detail cluster={picked?.c ?? null} vm={picked?.vm ?? ''} spanMs={choice.ms} />
      </section>
      <section className="card">
        <p className="eyebrow">WHAT THIS CANNOT SHOW</p>
        <ul className="tl-notes">
          <li>Policy changes show only the latest change for each VM. The daemon does not keep a history of them.</li>
          <li>Packet drops are counters on the Drops page. The daemon records no time for them, so they are not drawn here. TCP retransmits are.</li>
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
