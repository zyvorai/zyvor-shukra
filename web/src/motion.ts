// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/** Easing for count-ups and arcs: quick start, soft landing. t is 0 to 1. */
export function easeOutCubic(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - c, 3);
}

/** The value a count-up shows t of the way from a to b, as a whole number. */
export function countAt(from: number, to: number, t: number): number {
  return Math.round(from + (to - from) * easeOutCubic(t));
}

/** Length of a circle's outline for a radius, and the dash that fills a share of it. */
export function circumference(r: number): number {
  return 2 * Math.PI * r;
}

export function arcDash(share: number, r: number): { dash: number; gap: number } {
  const c = circumference(r);
  const s = Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 0;
  return { dash: c * s, gap: c - c * s };
}

/** Where a dot sits on a circle: angle in degrees, 0 at the top, clockwise. */
export function onCircle(cx: number, cy: number, r: number, deg: number): { x: number; y: number } {
  const a = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

/** Spreads n dots evenly around a circle, starting at startDeg. */
export function spread(n: number, startDeg = 0): number[] {
  return Array.from({ length: n }, (_, i) => (startDeg + (360 * i) / Math.max(1, n)) % 360);
}

/** Widths in percent for a stacked bar; parts that are zero get no width, and all zero gives all zero. */
export function shares(parts: number[]): number[] {
  const total = parts.reduce((s, p) => s + (Number.isFinite(p) && p > 0 ? p : 0), 0);
  if (total === 0) return parts.map(() => 0);
  return parts.map((p) => (Number.isFinite(p) && p > 0 ? (p / total) * 100 : 0));
}
