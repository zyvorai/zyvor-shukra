// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/** The "who hurt me" grid: for each VM that lost CPU, how much each other VM, its own threads and the host took. */

export type Pair = { victim: string; culprit: string; preemptedNs: number; share: number };
export type Victim = { vm: string; preemptedNs: number; preemptions?: number; byOtherVmsNs: number; bySelfNs: number; byHostNs: number };

export type Cell = { ns: number; /** share of that VM's own preemption, 0 to 1 */ share: number };
export type MatrixRow = { vm: string; total: number; cells: Cell[]; self: Cell; host: Cell };
export type Matrix = { culprits: string[]; rows: MatrixRow[] };

const pos = (n: unknown): number => {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? v : 0;
};

const cell = (ns: number, total: number): Cell => ({ ns, share: total > 0 ? Math.min(1, ns / total) : 0 });

/**
 * One row per VM that was preempted, most-preempted first. Columns are the VMs that took CPU, in order of how much
 * they took in all, then the VM's own threads and host tasks. A cell is empty (zero) when that source took nothing.
 */
export function buildMatrix(victims: Victim[], pairs: Pair[]): Matrix {
  const took = new Map<string, number>();
  for (const p of pairs) took.set(p.culprit, (took.get(p.culprit) ?? 0) + pos(p.preemptedNs));
  const culprits = [...took.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([vm]) => vm);

  const rows = victims
    .map((v): MatrixRow => {
      const total = pos(v.preemptedNs);
      const cells = culprits.map((c) => {
        const p = pairs.find((x) => x.victim === v.vm && x.culprit === c);
        return cell(p ? pos(p.preemptedNs) : 0, total);
      });
      return { vm: v.vm, total, cells, self: cell(pos(v.bySelfNs), total), host: cell(pos(v.byHostNs), total) };
    })
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total || a.vm.localeCompare(b.vm));
  return { culprits, rows };
}

/** The biggest single source of a VM's lost CPU, as words, or '' when it lost none. */
export function biggestSource(m: Matrix, vm: string): string {
  const r = m.rows.find((x) => x.vm === vm);
  if (!r) return '';
  const options: [string, Cell][] = [...m.culprits.map((c, i): [string, Cell] => [c, r.cells[i]]), ['its own threads', r.self], ['host tasks', r.host]];
  const top = options.filter(([, c]) => c.ns > 0).sort((a, b) => b[1].ns - a[1].ns)[0];
  return top ? `${top[0]} took ${Math.round(top[1].share * 100)}% of it` : '';
}
