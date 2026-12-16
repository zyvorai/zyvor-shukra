// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

export type KindCount = { kind: string; count: number };
export type VMBaseline = {
  vm: string;
  since: string;
  learning: boolean;
  learnUntil: string;
  counts?: KindCount[];
  alertsToday: number;
  alerts: number;
  suppressed: number;
};
export type Learned = { kind: string; item: string; first: string; last: string };

const KIND_LABEL: Record<string, string> = {
  destination: 'Networks it connects to',
  'dns-suffix': 'Sites it looks up',
  'inbound-peer': 'Who connects in',
};

export function kindLabel(kind: string): string {
  return KIND_LABEL[kind] ?? kind.replace(/-/g, ' ');
}

/** How long until a VM stops learning, as words. A VM that has finished learning says so. */
export function learningLabel(row: Pick<VMBaseline, 'learning' | 'learnUntil'>, now: Date): string {
  if (!row.learning) return 'Learned: first sightings now raise an alert';
  const left = new Date(row.learnUntil).getTime() - now.getTime();
  if (!Number.isFinite(left) || left <= 0) return 'Learning, finishing now';
  const h = Math.floor(left / 3600000);
  const m = Math.floor((left % 3600000) / 60000);
  if (h >= 48) return `Learning, ${Math.round(h / 24)} more days`;
  if (h >= 1) return `Learning, ${h} h ${m} min more`;
  return `Learning, ${Math.max(1, m)} min more`;
}

export function totalLearned(row: Pick<VMBaseline, 'counts'>): number {
  return (row.counts ?? []).reduce((s, c) => s + (Number.isFinite(c.count) ? c.count : 0), 0);
}

/** Items of one kind, most recently seen first. */
export function itemsOfKind(items: Learned[], kind: string): Learned[] {
  return items.filter((i) => i.kind === kind).sort((a, b) => b.last.localeCompare(a.last));
}
