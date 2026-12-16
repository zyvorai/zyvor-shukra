// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import VMInput from '../components/VMInput';
import { defaultA, diffReadings, findingChanges, formatValue, readMoment, type IncidentBody, type Moment, type Row } from '../compare';
import { atFromInput, incidentPath, PAST_WINDOWS } from '../explainQuery';
import { useVMName } from '../useVMName';

type Loaded = { a: IncidentBody | null; b: IncidentBody | null; errA: string; errB: string };

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

function cell(row: Row, v: number | null): string {
  return v === null ? 'not reported' : formatValue(v, row.unit);
}

function MomentCard({ name, at, moment, err }: { name: string; at: string; moment: Moment | null; err: string }) {
  return (
    <section className="card">
      <p className="eyebrow">MOMENT {name}</p>
      <h3>{at}</h3>
      {err !== '' && <p className="warning">{err}</p>}
      {moment === null && err === '' && <p>Loading.</p>}
      {moment && moment.ok && <p>Stored data found. {moment.why}</p>}
      {moment && !moment.ok && <p className="warning">No data for this moment. {moment.why}</p>}
      {moment?.ok && moment.notes.map((n) => <p key={n} className="hint">{n}</p>)}
    </section>
  );
}

export default function Compare() {
  const { vm, setVM, names } = useVMName();
  const [aInput, setAInput] = useState(() => defaultA(new Date()));
  const [bInput, setBInput] = useState('');
  const [window, setWindow] = useState('15m');
  // "Now" is fixed when the page opens or when the operator asks again, so the numbers do not shift under them.
  const [nowIso, setNowIso] = useState(() => new Date().toISOString());
  const aIso = atFromInput(aInput);
  const bIso = bInput === '' ? nowIso : atFromInput(bInput);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (vm === '' || aIso === '' || bIso === '') return;
    let stop = false;
    setLoaded(null);
    const get = (at: string) =>
      api<IncidentBody>(incidentPath(vm, window, at)).then(
        (body) => ({ body, err: '' }),
        (e: unknown) => ({ body: null, err: String(e) }),
      );
    void Promise.all([get(aIso), get(bIso)]).then(([a, b]) => {
      if (!stop) setLoaded({ a: a.body, b: b.body, errA: a.err, errB: b.err });
    });
    return () => {
      stop = true;
    };
  }, [vm, window, aIso, bIso]);

  const momentA = useMemo(() => (loaded && !loaded.errA ? readMoment(loaded.a) : null), [loaded]);
  const momentB = useMemo(() => (loaded && !loaded.errB ? readMoment(loaded.b) : null), [loaded]);
  const diff = useMemo(() => (momentA?.ok && momentB?.ok ? diffReadings(momentA.readings, momentB.readings) : null), [momentA, momentB]);
  const changes = useMemo(() => (momentA?.ok && momentB?.ok ? findingChanges(momentA.findings, momentB.findings) : []), [momentA, momentB]);
  const backwards = aIso !== '' && bIso !== '' && aIso >= bIso;

  return (
    <div>
      <div className="toolbar">
        <label>
          VM
          <VMInput value={vm} names={names} onChange={setVM} label="VM to compare" />
        </label>
        <label>
          A (earlier)
          <input type="datetime-local" value={aInput} onChange={(e) => setAInput(e.target.value)} aria-label="Moment A" />
        </label>
        <label>
          B (blank is now)
          <input type="datetime-local" value={bInput} onChange={(e) => setBInput(e.target.value)} aria-label="Moment B, blank for now" />
        </label>
        <label>
          Look back
          <select value={window} onChange={(e) => setWindow(e.target.value)} aria-label="How far back each moment looks">
            {PAST_WINDOWS.map((w) => (
              <option key={w.value} value={w.value}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
        {bInput === '' && (
          <button type="button" onClick={() => setNowIso(new Date().toISOString())}>
            Compare to now again
          </button>
        )}
      </div>
      <p className="hint compare-how">
        Both moments are read the same way, from the daemon's stored snapshots, which are taken every 5 minutes and kept only when it runs with a data directory. A moment needs a snapshot within 10 minutes before it
        and another at least 5 minutes older. "Now" is therefore the newest snapshot, up to 5 minutes old. The daemon says so when it has nothing for a moment, and nothing is filled in.
      </p>
      {aIso === '' && <p className="warning">Pick a time for A.</p>}
      {backwards && <p className="warning">A is not before B, so a rise reads as a fall.</p>}
      <div className="grid">
        <MomentCard name="A" at={aIso === '' ? 'no time chosen' : when(aIso)} moment={momentA} err={loaded?.errA ?? ''} />
        <MomentCard name="B" at={bInput === '' ? `now (${when(nowIso)})` : when(bIso)} moment={momentB} err={loaded?.errB ?? ''} />
        {diff && (
          <section className="card span2">
            <p className="eyebrow">WHAT CHANGED</p>
            <h3>{diff.moved.length === 0 ? 'Nothing moved enough to rank' : `${diff.moved.length} ${diff.moved.length === 1 ? 'number' : 'numbers'} moved, biggest first`}</h3>
            {diff.moved.length > 0 && (
              <div className="matrix-scroll">
                <table className="compare-table">
                  <thead>
                    <tr>
                      <th>Number</th>
                      <th>A</th>
                      <th>B</th>
                      <th>Change</th>
                      <th>In words</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diff.moved.map((row) => (
                      <tr key={row.key}>
                        <td>{row.label}</td>
                        <td>{cell(row, row.a)}</td>
                        <td>{cell(row, row.b)}</td>
                        <td className={`compare-change is-${row.direction}`}>{row.change}</td>
                        <td>{row.sentence}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="hint">
              {diff.unchanged.length} unchanged, {diff.tiny} too small to rank. Ranked by change relative to the A value; very small values are ignored. The verdict's numbers (preemption, block latency, retransmits, drops) appear
              only when the daemon found them above its own reporting level, so "not reported" means below that level, not zero.
            </p>
            {changes.length > 0 && (
              <>
                <h3>Verdict causes that changed</h3>
                <ul>
                  {changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}
        {momentA && momentB && !diff && !loaded?.errA && !loaded?.errB && (
          <section className="card span2">
            <p className="eyebrow">WHAT CHANGED</p>
            <h3>Cannot compare these two</h3>
            <p>At least one moment has no stored data, so there is nothing to put beside the other. Pick times the daemon has snapshots for.</p>
          </section>
        )}
      </div>
    </div>
  );
}
