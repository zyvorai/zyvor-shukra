// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useState } from 'react';
import { api } from '../api';
import { itemsOfKind, kindLabel, learningLabel, totalLearned, type Learned, type VMBaseline } from '../baselineView';
import { LIVE_MS, useAPI } from '../useAPI';

type Body = { enabled: boolean; persisted?: boolean; learn?: string; maxAlertsPerDay?: number; note?: string; rows?: VMBaseline[]; items?: Learned[] };

export default function Baselines() {
  const [picked, setPicked] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [tick, setTick] = useState(0);
  const { data, err } = useAPI<Body>('/api/v1/baseline', { refreshMs: LIVE_MS * 6 });
  const detail = useAPI<Body>(picked === '' ? '/api/v1/baseline' : `/api/v1/baseline?vm=${encodeURIComponent(picked)}&items=1&n=${tick}`);
  const now = new Date();
  const rows = data?.rows ?? [];
  const items = picked === '' ? [] : (detail.data?.items ?? []);
  const kinds = [...new Set(items.map((i) => i.kind))];

  async function forget() {
    setConfirming(false);
    try {
      await api<unknown>('/api/v1/baseline/forget', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vm: picked }) });
      setResult({ ok: true, text: `${picked}'s baseline was forgotten. It is learning again from now, and nothing it does while it learns raises an alert.` });
      setTick((t) => t + 1);
    } catch (e) {
      setResult({ ok: false, text: String(e) });
    }
  }

  if (err) return <p className="warning">{err}</p>;
  if (data && !data.enabled) {
    return (
      <section className="card">
        <p className="eyebrow">BASELINES</p>
        <h3>Baselines are off</h3>
        <p>{data.note || 'The rules file has no baselines section.'}</p>
        <p className="hint">Turn them on in the rules file and restart the daemon. Until then nothing is learned and no first-sighting alert fires.</p>
      </section>
    );
  }

  return (
    <div className="grid">
      <section className="card span3">
        <p className="eyebrow">WHAT EACH VM NORMALLY DOES</p>
        <h3>{rows.length} VM{rows.length === 1 ? '' : 's'} with a baseline</h3>
        {data?.learn && (
          <p className="hint">
            Learning period {data.learn}. At most {data.maxAlertsPerDay ?? '—'} first-sighting alerts a day per VM. {data.persisted ? 'Kept across restarts.' : 'Lost when the daemon restarts.'}
          </p>
        )}
        {data && rows.length === 0 && <p className="empty-state">No VM has a baseline yet.</p>}
        <div className="investigation-table">
          <table>
            <thead>
              <tr>
                <th>VM</th>
                <th>State</th>
                <th>Learned</th>
                <th>Alerts today</th>
                <th>Suppressed</th>
                <th><span className="sr-only">Details</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.vm} className={picked === r.vm ? 'is-picked' : ''}>
                  <td><strong>{r.vm}</strong></td>
                  <td>{learningLabel(r, now)}</td>
                  <td>{totalLearned(r)}</td>
                  <td>{r.alertsToday}</td>
                  <td>{r.suppressed}</td>
                  <td>
                    <button type="button" className="link" aria-expanded={picked === r.vm} aria-label={`${picked === r.vm ? 'Hide' : 'What it learned'}: ${r.vm}`} onClick={() => { setPicked(picked === r.vm ? '' : r.vm); setConfirming(false); setResult(null); }}>
                      {picked === r.vm ? 'Hide' : 'What it learned'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {picked !== '' && (
        <section className="card span3">
          <p className="eyebrow">{picked}</p>
          <h3>What it has learned</h3>
          {items.length === 0 && <p className="empty-state">Nothing learned yet.</p>}
          <div className="learned">
            {kinds.map((k) => (
              <div key={k}>
                <h4>{kindLabel(k)}</h4>
                <ul>
                  {itemsOfKind(items, k).slice(0, 12).map((i) => (
                    <li key={i.item}>
                      <code>{i.item}</code>
                      <span>last {i.last.slice(0, 16).replace('T', ' ')}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {result && <p className={result.ok ? 'result-ok' : 'warning'}>{result.text}</p>}
          {confirming ? (
            <div className="confirm">
              <p>Forget everything {picked} has learned? It starts learning again, and while it learns nothing new it does raises an alert. This cannot be undone.</p>
              <button type="button" className="primary" onClick={forget}>Forget {picked}'s baseline</button>
              <button type="button" onClick={() => setConfirming(false)}>Keep it</button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirming(true)}>Forget this baseline…</button>
          )}
        </section>
      )}
    </div>
  );
}
