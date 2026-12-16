// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useState } from 'react';
import { api } from '../api';
import { counts, HEADLINE, normalize, reportText, sortChecks, worstOf, type Check, type Status } from '../healthView';
import { LIVE_MS, useAPI } from '../useAPI';

const LABEL: Record<Status, string> = { fail: 'Broken', warn: 'Attention', info: 'Note', ok: 'Fine' };

export default function Health() {
  const { data, err } = useAPI<{ checks?: Check[] }>('/api/v1/doctor', { refreshMs: LIVE_MS * 3 });
  const [note, setNote] = useState('');
  const checks = data?.checks ?? [];
  const worst = worstOf(checks);
  const n = counts(checks);

  async function copy() {
    try {
      await navigator.clipboard.writeText(reportText(checks));
      setNote('Copied. It holds only what the daemon reported.');
    } catch {
      setNote('The browser would not let this page copy. Select the checks and copy them by hand.');
    }
  }

  async function download() {
    setNote('');
    try {
      const body = await api<unknown>('/api/v1/export');
      const url = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `shukra-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNote('Saved. It names VMs, addresses and DNS names: treat it like the event list.');
    } catch (e) {
      setNote(String(e));
    }
  }

  return (
    <div>
      {err && <p className="warning" role="alert">{err}</p>}
      <section className={`card health-banner is-${worst}`}>
        <div className="health-mark" aria-hidden />
        <div aria-live="polite" aria-atomic="true">
          <p className="eyebrow">Doctor</p>
          <h3>{data ? HEADLINE[worst] : 'Checking…'}</h3>
          {data && (
            <p className="health-counts">
              {(['fail', 'warn', 'info', 'ok'] as Status[]).map((s) => (
                <span key={s} className={`chip is-${s}`}>
                  {n[s]} {LABEL[s].toLowerCase()}
                </span>
              ))}
            </p>
          )}
        </div>
        <div className="health-actions">
          <button type="button" onClick={copy} disabled={checks.length === 0}>
            Copy report
          </button>
          <button type="button" onClick={download}>
            Download export
          </button>
        </div>
      </section>
      {note && <p className="hint" role="status">{note}</p>}
      {data && checks.length === 0 && <p className="empty-state">The daemon returned no checks.</p>}
      <ul className="checks">
        {sortChecks(checks).map((c) => {
          const s = normalize(c.status);
          return (
            <li key={c.id} className={`check is-${s}`}>
              <span className={`chip is-${s}`}>{LABEL[s]}</span>
              <div>
                <strong>{c.title}</strong>
                {c.detail && <p>{c.detail}</p>}
                {c.fix && (
                  <p className="check-fix">
                    <b>To fix:</b> {c.fix}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
