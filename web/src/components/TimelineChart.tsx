// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { buildHash } from '../route';
import { clusterName, formatClock, KIND_STYLES, styleOf, type Cluster, type Mark, type MarkKind, type Timeline } from '../timeline';

export function Glyph({ kind, size = 14 }: { kind: MarkKind | 'mixed'; size?: number }) {
  const s = styleOf(kind);
  return (
    <svg className={`tl-glyph k-${kind}`} width={size} height={size} viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <path d={s.path} fill={s.filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={s.filled ? 0 : 1.8} />
    </svg>
  );
}

/** The key: each shape with its word. */
export function Legend() {
  return (
    <ul className="tl-legend" aria-label="Mark shapes">
      {KIND_STYLES.map((s) => (
        <li key={s.kind}>
          <Glyph kind={s.kind} />
          <span>
            {s.name} <small>({s.shape})</small>
          </span>
        </li>
      ))}
    </ul>
  );
}

type Props = {
  timeline: Timeline;
  selected: string;
  onSelect: (id: string) => void;
};

/** One row per VM on a shared axis. A mark is a button, so it works with a keyboard and a screen reader. */
export default function TimelineChart({ timeline, selected, onSelect }: Props) {
  const span = timeline.end - timeline.start;
  return (
    <div className="tl" role="group" aria-label="Incident timeline, one lane per virtual machine">
      <div className="tl-row tl-axis" aria-hidden="true">
        <span className="tl-name" />
        <div className="tl-track">
          {timeline.ticks.map((t) => (
            <span key={t.ts} className="tl-tick" style={{ left: `${t.at * 100}%` }}>
              {formatClock(t.ts, span)}
            </span>
          ))}
        </div>
      </div>
      {timeline.lanes.map((lane) => (
        <div key={lane.vm || '(host)'} className="tl-row" role="group" aria-label={`${lane.name}: ${lane.count} ${lane.count === 1 ? 'mark' : 'marks'} in this window`}>
          <span className="tl-name">{lane.name}</span>
          <div className="tl-track">
            {timeline.ticks.map((t) => (
              <i key={t.ts} className="tl-grid" style={{ left: `${t.at * 100}%` }} aria-hidden="true" />
            ))}
            {lane.clusters.map((c) => (
              <ClusterButton key={c.id} vm={lane.vm} cluster={c} span={span} selected={selected === c.id} onSelect={onSelect} />
            ))}
            {lane.count === 0 && <span className="tl-empty">Nothing in this window</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

function ClusterButton({ vm, cluster, span, selected, onSelect }: { vm: string; cluster: Cluster; span: number; selected: boolean; onSelect: (id: string) => void }) {
  const n = cluster.marks.length;
  const name = clusterName(vm, cluster, span);
  return (
    <button type="button" className={`tl-mark k-${cluster.kind}${selected ? ' on' : ''}`} style={{ left: `${cluster.at * 100}%` }} aria-label={name} aria-pressed={selected} title={name} onClick={() => onSelect(cluster.id)}>
      <Glyph kind={cluster.kind} />
      {n > 1 && <b className="tl-count">{n}</b>}
    </button>
  );
}

/** Detail for the chosen mark or cluster, with the way on to the VM page and the Flight recorder. */
export function Detail({ cluster, vm, spanMs }: { cluster: Cluster | null; vm: string; spanMs: number }) {
  if (cluster === null) return <p className="empty-state" id="tl-detail">Choose a mark to see what happened.</p>;
  return (
    <div id="tl-detail" className="tl-detail" aria-live="polite">
      <ul>
        {cluster.marks.map((m) => (
          <MarkRow key={m.id} m={m} spanMs={spanMs} />
        ))}
      </ul>
      <p className="tl-links">
        {vm !== '' ? <a href={`#${buildHash('vm', vm)}`}>Open {vm}</a> : <span>No VM is named on this mark.</span>}
        <a href={`#${buildHash('recorder')}`}>Open the Flight recorder{vm !== '' ? ` and pick ${vm}` : ''}</a>
      </p>
    </div>
  );
}

function MarkRow({ m, spanMs }: { m: Mark; spanMs: number }) {
  return (
    <li>
      <Glyph kind={m.kind} />
      <time dateTime={new Date(m.ts).toISOString()}>{formatClock(m.ts, spanMs)}</time>
      <strong>{m.label}</strong>
      <span>{m.detail}</span>
      <small>from {m.source}</small>
    </li>
  );
}
