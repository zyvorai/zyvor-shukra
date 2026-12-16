// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { baselineIndex, buildEdges, buildGraph, clip, countUnattached, filterEdges, layoutGraph, type BaselineIndex, type Edge, type Ev, type LearnedItem } from '../depmap';
import { LIVE_MS, useAPI } from '../useAPI';

const STATUS_WORD = { new: 'New to its baseline', known: 'In its baseline', unknown: 'No baseline to compare' } as const;
const fmt = (n: number) => n.toLocaleString('en-US');

function sourceWord(e: Edge) {
  return e.guest ? 'Guest (seen on its tap)' : "QEMU process (the VMM's own, not the guest)";
}

/** The picture and the table. Pure in its props, so it can be rendered without the daemon. */
export function DepMapGraph({
  events,
  vmNames,
  baselines,
  tapDrops = {},
  focus,
  newOnly,
  onFocus,
  maxGroups = 12,
}: {
  events: Ev[];
  vmNames: string[];
  baselines: Record<string, BaselineIndex | undefined>;
  /** Packets dropped on each VM's tap. A per-VM total: it cannot be tied to one destination. */
  tapDrops?: Record<string, number>;
  focus: string;
  newOnly: boolean;
  onFocus: (vm: string) => void;
  maxGroups?: number;
}) {
  const all = useMemo(() => buildEdges(events, baselines), [events, baselines]);
  const edges = useMemo(() => filterEdges(all, { vm: focus, newOnly }), [all, focus, newOnly]);
  const names = focus === '' ? vmNames : vmNames.filter((n) => n === focus);
  const graph = useMemo(() => buildGraph(edges, focus === '' ? vmNames : names, maxGroups), [edges, vmNames, names, focus, maxGroups]);
  const lay = useMemo(() => layoutGraph(graph), [graph]);
  const edgeById = new Map(graph.edges.map((e) => [e.id, e]));
  const unattached = countUnattached(events);
  const tags = (e: Edge) => [e.status === 'new' ? 'NEW' : '', e.blocked > 0 ? 'DROP' : ''].filter(Boolean).join(' ');

  if (graph.vms.length === 0 && graph.edges.length === 0) {
    return <p className="empty-state">{newOnly ? 'No new edges.' : 'No connections seen yet. The map fills in as VMs connect out.'}</p>;
  }
  return (
    <>
      <div className="depmap-scroll">
        <svg className="depmap" viewBox={`0 0 ${lay.width} ${lay.height}`} role="group" aria-label={`Dependency map: ${graph.vms.length} VMs, ${graph.groups.length} destination groups, ${graph.edges.length} edges. The table below lists the same edges.`}>
          {lay.edges.map((pe) => {
            const e = edgeById.get(pe.id);
            if (!e) return null;
            const cls = `dm-edge ${e.guest ? 'is-guest' : 'is-host'}${e.status === 'new' ? ' is-new' : ''}${e.blocked > 0 ? ' is-drop' : ''}`;
            return (
              <g key={pe.id}>
                <path className={cls} d={pe.d} strokeWidth={pe.width}>
                  <title>{`${e.vm} to ${e.group.label}: ${fmt(e.count)} (${sourceWord(e)}). ${STATUS_WORD[e.status]}.${e.blocked > 0 ? ` ${e.blocked} dropped by isolation.` : ''}`}</title>
                </path>
                {tags(e) !== '' && (
                  <text className="dm-tag" x={pe.mx} y={pe.my - 6} textAnchor="middle">
                    {tags(e)}
                  </text>
                )}
              </g>
            );
          })}
          {lay.vms.map((p) => {
            const drops = tapDrops[p.key] ?? 0;
            const on = focus === p.key;
            return (
              <g
                key={p.key}
                className={`dm-node dm-vm${on ? ' is-focus' : ''}`}
                role="button"
                tabIndex={0}
                aria-pressed={on}
                aria-label={`${on ? 'Show all VMs again' : `Focus ${p.key}`}${drops > 0 ? `. ${fmt(drops)} packets dropped on its tap` : ''}`}
                onClick={() => onFocus(on ? '' : p.key)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    onFocus(on ? '' : p.key);
                  }
                }}
              >
                <circle cx={p.x} cy={p.y} r={9} />
                <text x={p.x - 16} y={p.y + 4} textAnchor="end">
                  {clip(p.label, 30)}
                </text>
                {drops > 0 && (
                  <text className="dm-sub" x={p.x - 16} y={p.y + 17} textAnchor="end">
                    {`${fmt(drops)} dropped on its tap`}
                  </text>
                )}
              </g>
            );
          })}
          {lay.groups.map((p) => (
            <g key={p.key} className={`dm-node dm-group${p.key === '__more__' ? ' is-more' : ''}`}>
              <rect x={p.x - 8} y={p.y - 8} width={16} height={16} rx={4} />
              <text x={p.x + 16} y={p.y + 4}>
                {clip(p.label, 30)}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <ul className="dm-legend" aria-label="How to read the map">
        <li><i className="dm-key is-guest" aria-hidden /> Solid: the guest's own connections, seen on its tap</li>
        <li><i className="dm-key is-host" aria-hidden /> Dashed: the QEMU process's own connects. They are the VMM's, not the guest's</li>
        <li><i className="dm-key is-new" aria-hidden /> NEW: not in the VM's learned baseline</li>
        <li><i className="dm-key is-drop" aria-hidden /> DROP: isolation dropped a connect attempt</li>
        <li>Thicker means more often (log scale). Click a VM to focus it.</li>
      </ul>
      {graph.hidden > 0 && <p className="empty-state">{`${graph.hidden} more destination groups are folded into "+${graph.hidden} more". Focus one VM or show new edges only to see them.`}</p>}
      {unattached > 0 && <p className="empty-state">{`${unattached} connects by host processes that belong to no VM are not drawn.`}</p>}
      <div className="investigation-table">
        <table>
          <caption className="dm-caption">Every edge on the map, as a list</caption>
          <thead>
            <tr>
              <th scope="col">VM</th>
              <th scope="col">Destination</th>
              <th scope="col">Source</th>
              <th scope="col">Connections</th>
              <th scope="col">Lookups</th>
              <th scope="col">Dropped by isolation</th>
              <th scope="col">Ports</th>
              <th scope="col">Baseline</th>
            </tr>
          </thead>
          <tbody>
            {graph.edges.map((e) => (
              <tr key={e.id}>
                <th scope="row">{e.vm}</th>
                <td>{e.group.label}</td>
                <td>{sourceWord(e)}</td>
                <td>{fmt(e.connects)}</td>
                <td>{fmt(e.lookups)}</td>
                <td>{e.blocked > 0 ? fmt(e.blocked) : '—'}</td>
                <td>{e.ports.length > 0 ? e.ports.join(', ') : '—'}</td>
                <td>{e.guest ? STATUS_WORD[e.status] : 'Not applicable to the VMM'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {graph.edges.length === 0 && <p className="empty-state">{newOnly ? 'No new edges.' : 'This VM has no outbound connections in the recent events.'}</p>}
      </div>
    </>
  );
}

export default function DepMap() {
  const ev = useAPI<{ events: Ev[] }>('/api/v1/events', { refreshMs: LIVE_MS });
  const vms = useAPI<{ vms?: { name: string }[] }>('/api/v1/vms', { refreshMs: LIVE_MS });
  const tap = useAPI<{ rows?: { vm: string; droppedPackets?: number }[] }>('/api/v1/trace/tap', { refreshMs: LIVE_MS });
  const [focus, setFocus] = useState('');
  const [newOnly, setNewOnly] = useState(false);
  const [baselines, setBaselines] = useState<Record<string, BaselineIndex | undefined>>({});

  const events = ev.data?.events;
  const vmNames = useMemo(() => {
    const set = new Set<string>((vms.data?.vms ?? []).map((v) => v.name));
    for (const e of events ?? []) {
      const n = (e.vm as { name?: string } | undefined)?.name;
      if (n) set.add(n);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [vms.data, events]);
  const nameKey = vmNames.join('\n');

  // Each VM's learned items are a separate request (the daemon lists them for one VM at a time).
  useEffect(() => {
    let stop = false;
    const names = nameKey === '' ? [] : nameKey.split('\n');
    void Promise.all(
      names.map((n) =>
        api<{ enabled?: boolean; items?: LearnedItem[] }>(`/api/v1/baseline?vm=${encodeURIComponent(n)}&items=1`)
          .then((r) => [n, r.enabled ? baselineIndex(r.items ?? []) : undefined] as const)
          .catch(() => [n, undefined] as const),
      ),
    ).then((pairs) => {
      if (!stop) setBaselines(Object.fromEntries(pairs));
    });
    return () => {
      stop = true;
    };
  }, [nameKey]);

  const tapDrops = useMemo(() => Object.fromEntries((tap.data?.rows ?? []).filter((r) => (r.droppedPackets ?? 0) > 0).map((r) => [r.vm, r.droppedPackets as number])), [tap.data]);
  const err = ev.err || vms.err;

  return (
    <div>
      <p className="host-banner" role="note">
        Solid lines are the guest's own connections, seen on its tap. Dashed lines are the QEMU process's own connects: they are the VMM's, not the guest's, so guest_attributed is false. Destinations are grouped by network (/24 for IPv4, /64 for IPv6) or, when the guest asked for a name, by site.
      </p>
      <div className="toolbar">
        <label className="toolbar-check">
          <input type="checkbox" checked={newOnly} onChange={(e) => setNewOnly(e.target.checked)} /> New edges only
        </label>
        {focus !== '' && (
          <button type="button" className="secondary" onClick={() => setFocus('')}>
            {`Showing ${focus}. Show all VMs`}
          </button>
        )}
      </div>
      {err && <p className="warning">{err}</p>}
      <section className="card">
        <p className="eyebrow">MAP</p>
        <h3>Who connects to what</h3>
        {!events ? <p className="empty-state">Loading.</p> : <DepMapGraph events={events} vmNames={vmNames} baselines={baselines} tapDrops={tapDrops} focus={focus} newOnly={newOnly} onFocus={setFocus} />}
      </section>
    </div>
  );
}
