// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { Ev } from '../eventView';

const FIRST = ['ts', 'kind', 'vm', 'attribution', 'guest_attributed', 'proto', 'src', 'dst', 'dport', 'iface', 'blocked', 'policy'];

/** Every field the event has, the usual ones first and the rest in name order. Nothing is added that the event lacks. */
export function fieldsOf(e: Ev): [string, string][] {
  const keys = Object.keys(e).filter((k) => e[k] !== undefined && e[k] !== null);
  keys.sort((a, b) => {
    const ia = FIRST.indexOf(a);
    const ib = FIRST.indexOf(b);
    if (ia >= 0 || ib >= 0) return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
    return a.localeCompare(b);
  });
  return keys.map((k) => [k, show(e[k])]);
}

function show(v: unknown): string {
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** A side panel with every field of one event. Escape or the close button dismisses it. */
export default function FlowPanel({ event, onClose }: { event: Ev; onClose: () => void }) {
  useEffect(() => {
    const onKey = (k: KeyboardEvent) => k.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const panel = (
    <aside className="flow-panel" role="complementary" aria-label="Event details">
      <header>
        <h3>{String(event.kind ?? 'Event')}</h3>
        <button type="button" onClick={onClose} aria-label="Close event details">
          Close
        </button>
      </header>
      <dl>
        {fieldsOf(event).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
  // Rendered into the page body: inside an animated card, position: fixed would be measured from that card, not the window.
  return typeof document === 'undefined' ? panel : createPortal(panel, document.body);
}
