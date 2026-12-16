// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

export type Check = { id: string; status: string; title: string; detail?: string; fix?: string };
export type Status = 'fail' | 'warn' | 'info' | 'ok';

const ORDER: Status[] = ['fail', 'warn', 'info', 'ok'];

/** Anything the daemon sends that this console does not know is treated as a warning, never as fine. */
export function normalize(status: string): Status {
  return (ORDER as string[]).includes(status) ? (status as Status) : 'warn';
}

/** The worst status among the checks; ok when there are none to worry about. */
export function worstOf(checks: Check[]): Status {
  let worst = ORDER.length - 1;
  for (const c of checks) worst = Math.min(worst, ORDER.indexOf(normalize(c.status)));
  return ORDER[worst];
}

/** Checks worst first, keeping the daemon's order inside each status. */
export function sortChecks(checks: Check[]): Check[] {
  return checks
    .map((c, i) => ({ c, i }))
    .sort((a, b) => ORDER.indexOf(normalize(a.c.status)) - ORDER.indexOf(normalize(b.c.status)) || a.i - b.i)
    .map((x) => x.c);
}

export function counts(checks: Check[]): Record<Status, number> {
  const out: Record<Status, number> = { fail: 0, warn: 0, info: 0, ok: 0 };
  for (const c of checks) out[normalize(c.status)] += 1;
  return out;
}

export const HEADLINE: Record<Status, string> = {
  ok: 'Everything this build checks is fine.',
  info: 'Fine, with notes worth reading.',
  warn: 'Something needs attention.',
  fail: 'Something is broken.',
};

/** A plain-text report to paste into a ticket. It carries what the daemon said and nothing else. */
export function reportText(checks: Check[]): string {
  const c = counts(checks);
  const lines = [`Shukra doctor: ${worstOf(checks)} (${c.fail} fail, ${c.warn} warn, ${c.info} info, ${c.ok} ok)`, ''];
  for (const k of sortChecks(checks)) {
    lines.push(`[${normalize(k.status)}] ${k.title}`);
    if (k.detail) lines.push(`    ${k.detail}`);
    if (k.fix) lines.push(`    fix: ${k.fix}`);
  }
  return lines.join('\n');
}
