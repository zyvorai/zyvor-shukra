// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { expect, test } from 'vitest';
import { stepThemePref } from './theme';

test('arrow keys move through the appearance choices and wrap', () => {
  expect(stepThemePref('dark', 'ArrowRight')).toBe('light');
  expect(stepThemePref('dark', 'ArrowDown')).toBe('light');
  expect(stepThemePref('system', 'ArrowRight')).toBe('dark');
  expect(stepThemePref('dark', 'ArrowLeft')).toBe('system');
  expect(stepThemePref('light', 'ArrowUp')).toBe('dark');
});

test('Home and End jump to the ends and other keys are ignored', () => {
  expect(stepThemePref('light', 'Home')).toBe('dark');
  expect(stepThemePref('light', 'End')).toBe('system');
  expect(stepThemePref('light', 'Tab')).toBeNull();
  expect(stepThemePref('light', 'Enter')).toBeNull();
});
