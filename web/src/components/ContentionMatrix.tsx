// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { fmtNs } from '../hist';
import { biggestSource, type Matrix } from '../matrix';

const pct = (share: number) => `${Math.round(share * 100)}%`;

/**
 * Rows are the VMs that lost CPU, columns are who took it. A darker cell is a bigger share of that row's lost CPU.
 * A VM name opens that VM's page.
 */
export default function ContentionMatrix({ matrix, open }: { matrix: Matrix; open?: (vm: string) => void }) {
  if (matrix.rows.length === 0) return null;
  const cols = [...matrix.culprits, 'its own threads', 'host tasks'];
  return (
    <section className="card matrix-card">
      <p className="eyebrow">WHO HURT WHOM</p>
      <h3>Whose CPU each VM lost, and who took it</h3>
      <div className="matrix-scroll">
        <table className="matrix">
          <thead>
            <tr>
              <th scope="col">VM that waited</th>
              {cols.map((c) => (
                <th key={c} scope="col">{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((r) => {
              const cells = [...r.cells, r.self, r.host];
              return (
                <tr key={r.vm}>
                  <th scope="row">
                    {open ? (
                      <button type="button" className="link" onClick={() => open(r.vm)}>{r.vm}</button>
                    ) : (
                      r.vm
                    )}
                    <small>{fmtNs(r.total)} lost · {biggestSource(matrix, r.vm)}</small>
                  </th>
                  {cells.map((c, i) => (
                    <td
                      key={cols[i]}
                      className={c.ns > 0 ? 'hot' : 'cold'}
                      style={{ ['--heat' as string]: c.share }}
                      title={c.ns > 0 ? `${cols[i]} took ${fmtNs(c.ns)} from ${r.vm}: ${pct(c.share)} of what it lost` : `${cols[i]} took nothing from ${r.vm}`}
                    >
                      {c.ns > 0 ? (
                        <>
                          <b>{pct(c.share)}</b>
                          <span>{fmtNs(c.ns)}</span>
                        </>
                      ) : (
                        <span aria-label="none">·</span>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hint">Each row adds up to the time that VM&apos;s vCPUs waited for a host CPU. The host&apos;s view, not the guest&apos;s steal counter.</p>
    </section>
  );
}
