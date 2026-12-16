// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { LEVEL_WORD, worstLevel, type Gauge } from '../pressure';

/** CPU wait, I/O queue and memory pressure for one VM. The level is a word as well as a colour. */
export function PressureStrip({ gauges, compact = false }: { gauges: Gauge[]; compact?: boolean }) {
  const worst = worstLevel(gauges);
  return (
    <div className={`pressure${compact ? ' compact' : ''} is-${worst}`} role="group" aria-label={`Pressure: ${LEVEL_WORD[worst]}`}>
      {gauges.map((g, i) => (
        <div key={g.key} className={`gauge is-${g.level}`} title={g.note} style={{ ['--i' as string]: i }}>
          <div className="gauge-head">
            <span>{g.label}</span>
            <b>{g.level === 'none' ? '—' : g.value}</b>
          </div>
          <div className="gauge-bar" aria-hidden>
            <span style={{ width: `${Math.round(g.fill * 100)}%` }} />
          </div>
          <span className="gauge-word">{LEVEL_WORD[g.level]}</span>
        </div>
      ))}
    </div>
  );
}
