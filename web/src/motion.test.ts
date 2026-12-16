// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { expect, test } from 'vitest';
import { arcDash, circumference, countAt, easeOutCubic, onCircle, shares, spread } from './motion';

test('easing starts at 0, ends at 1 and never leaves that range', () => {
  expect(easeOutCubic(0)).toBe(0);
  expect(easeOutCubic(1)).toBe(1);
  expect(easeOutCubic(-3)).toBe(0);
  expect(easeOutCubic(9)).toBe(1);
  expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
});

test('a count-up lands exactly on its target and counts down as well as up', () => {
  expect(countAt(0, 18, 0)).toBe(0);
  expect(countAt(0, 18, 1)).toBe(18);
  expect(countAt(18, 4, 1)).toBe(4);
  expect(countAt(5, 5, 0.4)).toBe(5);
});

test('an arc fills the share asked for and clamps bad input', () => {
  const full = circumference(10);
  expect(arcDash(0.5, 10).dash).toBeCloseTo(full / 2);
  expect(arcDash(1, 10).gap).toBeCloseTo(0);
  expect(arcDash(2, 10).dash).toBeCloseTo(full);
  expect(arcDash(-1, 10).dash).toBe(0);
  expect(arcDash(NaN, 10).dash).toBe(0);
});

test('dots sit on the circle, starting at the top and going clockwise', () => {
  const top = onCircle(50, 50, 10, 0);
  expect(top.x).toBeCloseTo(50);
  expect(top.y).toBeCloseTo(40);
  const right = onCircle(50, 50, 10, 90);
  expect(right.x).toBeCloseTo(60);
  expect(right.y).toBeCloseTo(50);
  expect(spread(4)).toEqual([0, 90, 180, 270]);
  expect(spread(0)).toEqual([]);
});

test('a stacked bar adds up to 100 and gives empty parts nothing', () => {
  const s = shares([2, 1, 0, 1]);
  expect(s[2]).toBe(0);
  expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(100);
  expect(shares([0, 0])).toEqual([0, 0]);
  expect(shares([NaN, 4])).toEqual([0, 100]);
});
