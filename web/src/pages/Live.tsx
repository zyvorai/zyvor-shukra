// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useMemo, useRef, useState } from 'react';
import VMInput from '../components/VMInput';
import { hasText, vmOf } from '../eventView';
import { followStream, pushBounded, type LiveEvent } from '../sse';
import { useAPI } from '../useAPI';

const MAX = 200;

function detail(e: LiveEvent): string {
  const dst = e.dst ? `${String(e.dst)}${e.dport ? ':' + String(e.dport) : ''}` : '';
  return [dst, e.dns_name as string | undefined, e.message as string | undefined].filter(Boolean).join('  ·  ');
}

const time = (ts: unknown) => String(ts ?? '').slice(11, 19);

/** Events as the daemon records them. Reads the stream itself because EventSource cannot send the API token. */
export default function Live() {
  const vms = useAPI<{ vms?: { name: string }[] }>('/api/v1/vms');
  const names = (vms.data?.vms ?? []).map((v) => v.name);
  const [vm, setVM] = useState('');
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [state, setState] = useState<'connecting' | 'live' | 'retrying'>('connecting');
  const [paused, setPaused] = useState(false);
  const [missed, setMissed] = useState(0);
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const pausedRef = useRef(false);
  pausedRef.current = paused;

  useEffect(() => {
    const ctl = new AbortController();
    setEvents([]);
    setMissed(0);
    void followStream({
      vm,
      signal: ctl.signal,
      onState: setState,
      onEvent: (e) => {
        if (pausedRef.current) setMissed((m) => m + 1);
        else setEvents((list) => pushBounded(list, [e], MAX));
      },
    });
    return () => ctl.abort();
  }, [vm]);

  const kinds = useMemo(() => [...new Set(events.map((e) => String(e.kind)))].sort(), [events]);
  const shown = events.filter((e) => (kind === '' || e.kind === kind) && hasText(e, q));

  return (
    <div>
      <div className="toolbar">
        <label>
          VM
          <VMInput value={vm} names={names} onChange={setVM} label="Only this VM" />
        </label>
        <label>
          Search
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="address, name, kind" aria-label="Search the feed" />
        </label>
        <button type="button" className={paused ? 'primary' : ''} onClick={() => { setPaused((p) => !p); setMissed(0); }}>
          {paused ? `Resume${missed > 0 ? ` (${missed} new)` : ''}` : 'Pause'}
        </button>
        <button type="button" onClick={() => setEvents([])}>
          Clear
        </button>
        <span className={`live-state is-${state}`} role="status">
          <i aria-hidden /> {state === 'live' ? 'Live' : state === 'connecting' ? 'Connecting' : 'Reconnecting'}
        </span>
      </div>
      {kinds.length > 1 && (
        <p className="chips" role="group" aria-label="Filter by kind">
          <button type="button" className={kind === '' ? 'on' : ''} aria-pressed={kind === ''} onClick={() => setKind('')}>All</button>
          {kinds.map((k) => (
            <button key={k} type="button" className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(kind === k ? '' : k)}>
              {k}
            </button>
          ))}
        </p>
      )}
      <section className="card">
        <p className="eyebrow">LIVE FEED</p>
        <h3>{shown.length} shown{events.length > shown.length ? ` of ${events.length}` : ''}</h3>
        {shown.length === 0 && <p className="empty-state">{state === 'live' ? 'Waiting for the next event.' : 'Connecting to the daemon.'}</p>}
        <ol className="feed" aria-live="off">
          {shown.map((e, i) => (
            <li key={String(e.seq ?? i) + String(e.ts)} className={`feed-row kind-${String(e.kind)}`}>
              <time>{time(e.ts)}</time>
              <span className="feed-kind">{String(e.kind)}</span>
              <strong>{vmOf(e) || 'host'}</strong>
              <span className="feed-detail">{detail(e)}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
