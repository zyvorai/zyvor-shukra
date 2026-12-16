// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/** What the operator chose. Dark is the default; System follows the OS and tracks it live. */
export type ThemePref = 'dark' | 'light' | 'system';
/** What is actually painted. */
export type Theme = 'dark' | 'light';

const STORAGE_KEY = 'shukra-theme';

export const THEME_PREFS: ThemePref[] = ['dark', 'light', 'system'];

export function parseThemePref(v: string | null | undefined): ThemePref {
  return v === 'light' || v === 'system' || v === 'dark' ? v : 'dark';
}

export function readStoredThemePref(): ThemePref {
  try {
    return parseThemePref(localStorage.getItem(STORAGE_KEY));
  } catch {
    return 'dark';
  }
}

export function systemPrefersDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveTheme(pref: ThemePref, systemDark: boolean): Theme {
  if (pref === 'system') return systemDark ? 'dark' : 'light';
  return pref;
}

export function applyThemePref(pref: ThemePref): Theme {
  const theme = resolveTheme(pref, systemPrefersDark());
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#000000' : '#f5f5f7');
  try {
    localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    /* ignore */
  }
  return theme;
}

/** The next preference in the order the toggle cycles through. */
export function nextThemePref(pref: ThemePref): ThemePref {
  return THEME_PREFS[(THEME_PREFS.indexOf(pref) + 1) % THEME_PREFS.length];
}
