// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useMemo, useRef, useState } from 'react';
import { filterItems, moveIndex, type PaletteItem } from '../palette';
import { useAPI } from '../useAPI';

/** Search over pages, VMs and actions. Opens with Cmd/Ctrl+K or "/", closes with Escape. */
export default function CommandPalette({ items: base, onRun, onClose }: { items: PaletteItem[]; onRun: (id: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  // The VM list is read when the palette opens, so it only asks the daemon while someone is searching.
  const vms = useAPI<{ vms?: { name: string; runtime: string; hypervisor?: string }[] }>('/api/v1/vms');
  const items = useMemo(() => {
    const found: PaletteItem[] = (vms.data?.vms || []).map((v) => ({
      id: `vm:${v.name}`,
      group: 'Virtual machines',
      label: v.name,
      hint: [v.runtime, v.hypervisor].filter(Boolean).join(' · '),
    }));
    const at = base.findIndex((i) => i.group === 'Actions');
    return at < 0 ? [...base, ...found] : [...base.slice(0, at), ...found, ...base.slice(at)];
  }, [base, vms.data]);
  const results = useMemo(() => filterItems(items, query), [items, query]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => previous?.focus?.();
  }, []);
  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index, results]);

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex((i) => moveIndex(i, 1, results.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex((i) => moveIndex(i, -1, results.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = results[index];
      if (hit) onRun(hit.id);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Tab') {
      // The input is the only stop in this dialog, so keep focus from leaking to the page behind it.
      e.preventDefault();
    }
  }

  let lastGroup = '';
  return (
    <div className="palette-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search the console" onKeyDown={onKey}>
        <div className="palette-field">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4.5 4.5" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, VMs and actions"
            aria-label="Search"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls="palette-list"
            aria-activedescendant={results[index] ? `palette-${results[index].id}` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          <kbd>esc</kbd>
        </div>
        <p className="sr-only" role="status">
          {query === '' ? '' : results.length === 0 ? 'No results' : `${results.length} result${results.length === 1 ? '' : 's'}`}
        </p>
        <ul id="palette-list" className="palette-list" role="listbox" ref={listRef}>
          {results.length === 0 && <li className="palette-empty" role="presentation">Nothing matches &ldquo;{query}&rdquo;.</li>}
          {results.map((r, i) => {
            const header = r.group !== lastGroup ? r.group : '';
            lastGroup = r.group;
            return (
              <li key={r.id} role="presentation">
                {header && <p className="palette-group">{header}</p>}
                <div
                  id={`palette-${r.id}`}
                  role="option"
                  aria-selected={i === index}
                  className="palette-row"
                  onMouseMove={() => setIndex(i)}
                  onClick={() => onRun(r.id)}
                >
                  <span className="palette-label">{r.label}</span>
                  {r.hint && <span className="palette-hint">{r.hint}</span>}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="palette-foot">
          <kbd>↑</kbd> <kbd>↓</kbd> to move · <kbd>↵</kbd> to open · <kbd>?</kbd> for all shortcuts
        </p>
      </div>
    </div>
  );
}

const SHORTCUTS: [string, string][] = [
  ['⌘K  or  /', 'Search pages, VMs and actions'],
  ['g then o', 'Overview'],
  ['g then v', 'Virtual machines'],
  ['g then e', 'Explain'],
  ['g then r', 'Flight recorder'],
  ['g then k · s · c · b · m · p', 'KVM · Scheduler · Contention · Block · Memory · Programs'],
  ['g then n · d · a · i', 'Connections · Detections · Actions · Isolate'],
  ['g then h · l · u', 'Health · Live feed · Baselines'],
  ['g then t', 'Incident timeline'],
  ['t', 'Cycle the theme: dark, light, system'],
  ['?', 'This list'],
  ['esc', 'Close'],
];

export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const doneRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => previous?.focus?.();
  }, []);
  return (
    <div className="palette-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="palette shortcuts"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        tabIndex={-1}
        ref={ref}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          else if (e.key === 'Tab') {
            e.preventDefault();
            doneRef.current?.focus();
          }
        }}
      >
        <h2>Keyboard shortcuts</h2>
        <dl>
          {SHORTCUTS.map(([k, d]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{d}</dd>
            </div>
          ))}
        </dl>
        <button type="button" ref={doneRef} onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}
