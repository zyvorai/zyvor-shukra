// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { PACKET_RULES, PREVIEW_LIMIT, portsText, type Peer, type Preview } from '../isolatePreview';

/** How many destinations each list shows before it says how many more there are. */
export const SHOWN = 8;

function Row({ g }: { g: Peer }) {
  const detail = [portsText(g.ports) && `port ${portsText(g.ports)}`, g.names.slice(0, 2).join(', ')].filter(Boolean).join(' · ');
  return (
    <li>
      <code>{g.addr}</code>
      <span className="iso-count">{g.count === 1 ? '1 event' : `${g.count} events`}</span>
      {detail && <span className="iso-detail">{detail}</span>}
    </li>
  );
}

function List({ title, tone, empty, rows }: { title: string; tone: 'cut' | 'kept'; empty: string; rows: Peer[] }) {
  return (
    <div className={`iso-list iso-${tone}`}>
      <h5>
        {title} <span className="chip">{rows.length}</span>
      </h5>
      {rows.length === 0 ? (
        <p className="empty-state">{empty}</p>
      ) : (
        <ul>
          {rows.slice(0, SHOWN).map((g) => (
            <Row key={g.addr} g={g} />
          ))}
          {rows.length > SHOWN && <li className="iso-more">and {rows.length - SHOWN} more</li>}
        </ul>
      )}
    </div>
  );
}

/**
 * What isolating the VM would do, read from what the daemon already knows. It only reads: it has no
 * button and sends nothing, and it sits above the confirm step without changing it.
 */
export default function IsolationPreview({
  vm,
  taps,
  allow,
  preview,
  enforced,
  whenDaemonStops,
}: {
  vm: string;
  taps: string[];
  allow: string[];
  preview: Preview | null;
  enforced: boolean;
  whenDaemonStops: string;
}) {
  return (
    <section className="iso-preview" aria-label={`Isolation preview for ${vm}`}>
      <h4>Preview: what isolating {vm} would do</h4>
      <p className="iso-lead">
        Nothing changes until you confirm. {enforced ? '' : 'Enforcement is not attached, so isolating is refused today; this is what it would do once it is. '}
        {taps.length > 0 ? `The rule would go on ${taps.length === 1 ? 'its tap' : 'its taps'} ${taps.join(', ')}.` : 'The daemon reports no tap for this VM, so there is nothing to isolate yet.'}
      </p>
      {preview === null ? (
        <p className="empty-state">Reading recent events…</p>
      ) : (
        <>
          {allow.length === 0 && <p className="warning">The allow list is empty, so every destination below would be cut.</p>}
          <div className="iso-grid">
            <List title="Would be cut" tone="cut" empty="Nothing the VM contacted recently would be cut." rows={preview.cut} />
            <List title="Would keep working" tone="kept" empty="Nothing the VM contacted recently is on the allow list." rows={preview.kept} />
          </div>
          {preview.cut.length + preview.kept.length === 0 && <p className="empty-state">No recent traffic from this VM was seen on its tap.</p>}
        </>
      )}
      <p>{PACKET_RULES}</p>
      {allow.length > 0 && (
        <p>
          Allow list: <code>{allow.join(', ')}</code>
        </p>
      )}
      {whenDaemonStops && <p>If the daemon stops: {whenDaemonStops}</p>}
      <p className="iso-limit">{PREVIEW_LIMIT}</p>
    </section>
  );
}
