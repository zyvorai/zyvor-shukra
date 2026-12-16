// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useRef, useState } from 'react';
import { stepThemePref, type ThemePref } from '../theme';
import { HEADLINE, worstOf, type Check } from '../healthView';
import { useAPI } from '../useAPI';
import AccountMenu from './AccountMenu'; // user accounts
import { canSee, type Me } from '../users';

export type Page =
  | 'overview'
  | 'vms'
  | 'recorder'
  | 'explain'
  | 'kvm'
  | 'sched'
  | 'contention'
  | 'advice'
  | 'block'
  | 'memory'
  | 'programs'
  | 'connections'
  | 'drops'
  | 'detections'
  | 'actions'
  | 'policy'
  | 'isolate'
  | 'vm'
  | 'health'
  | 'live'
  | 'baselines'
  | 'compare' // Compare two moments
  | 'map'
  | 'timeline'
  | 'users'; // user accounts

type NavLink = { page: Page; label: string; blurb: string };
type NavGroup = { label: string; page?: Page; children?: NavLink[] };

export const groups: NavGroup[] = [
  { label: 'Overview', page: 'overview' },
  {
    label: 'Investigate',
    children: [
      { page: 'vms', label: 'Virtual machines', blurb: 'VM identity from the host (QEMU command line, FluxVM store). Not an agent inside the guest.' },
      { page: 'recorder', label: 'Flight recorder', blurb: 'Bounded per-VM history. Replay the last 60 seconds.' },
      { page: 'live', label: 'Live feed', blurb: 'Events as the daemon records them, with pause, search and a kind filter.' },
      { page: 'explain', label: 'Explain', blurb: 'Why this VM looks slow, from the counters we actually have.' },
      { page: 'compare', label: 'Compare', blurb: 'What changed for a VM between two moments, ranked, from stored snapshots.' }, // Compare two moments
      { page: 'timeline', label: 'Incident timeline', blurb: 'One lane per VM on a shared time axis: detections, OOM kills, isolations, policy changes and TCP retransmits.' },
    ],
  },
  {
    label: 'Diagnostics',
    children: [
      { page: 'kvm', label: 'KVM', blurb: 'Exit, entry, MMIO, and PIO counters per QEMU thread group.' },
      { page: 'sched', label: 'Scheduler', blurb: 'On-CPU time, wakeup delay and vCPU preemption for those threads.' },
      { page: 'contention', label: 'Contention', blurb: 'Which VM took whose CPU, and what it was doing meanwhile.' },
      { page: 'advice', label: 'Right-size', blurb: 'Over-provisioned or starved VMs, with the numbers behind it.' },
      { page: 'block', label: 'Block', blurb: 'Service time, queue time and errors for the QEMU I/O thread.' },
      { page: 'memory', label: 'Memory', blurb: 'Direct reclaim stalls and OOM kills of the VMM process, not the guest.' },
      { page: 'health', label: 'Health', blurb: 'The daemon checks itself: what is broken, what needs attention, and how to fix it.' },
      { page: 'programs', label: 'Programs', blurb: 'Attached, detached, or missing. A missing KVM module does not stop the others.' },
    ],
  },
  {
    label: 'Network',
    children: [
      { page: 'connections', label: 'Host connections', blurb: 'The QEMU process\'s connects, and the guest\'s own from its tap.' },
      { page: 'map', label: 'Dependency map', blurb: 'Which VM connects to which networks and sites, how often, and what is new to its baseline.' },
      { page: 'drops', label: 'Drops', blurb: 'Packets the kernel dropped on VM taps, and whether Shukra dropped them.' },
    ],
  },
  {
    label: 'Security',
    children: [
      { page: 'detections', label: 'Detections', blurb: 'Rule hits: destinations, ports, DNS names, exec and thresholds.' },
      { page: 'actions', label: 'Actions', blurb: 'Proposed isolations waiting for a decision, and what responses did.' },
      { page: 'baselines', label: 'Baselines', blurb: 'What each VM normally does, so a first sighting stands out. Forget one to learn again.' },
      { page: 'policy', label: 'Egress policy', blurb: 'Which networks each VM may start connections to: audited first, then enforced with a timer that reverts it.' },
      { page: 'users', label: 'Users', blurb: 'Who can sign in, and whether they can change things. Admins only.' }, // user accounts
      { page: 'isolate', label: 'Isolate', blurb: 'Cut a VM off except the management network. Needs the tap program and an allow list.' },
    ],
  },
];

const OPEN_DELAY_MS = 120;
const CLOSE_DELAY_MS = 450;

export default function Nav({
  page,
  setPage,
  themePref,
  onThemePref,
  onSearch,
  onLogout,
  who = null,
  onChangePassword = () => {},
}: {
  page: Page;
  setPage: (p: Page) => void;
  themePref: ThemePref;
  onThemePref: (t: ThemePref) => void;
  onSearch: () => void;
  onLogout: () => void;
  who?: Me | null; // user accounts
  onChangePassword?: () => void;
}) {
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const doctor = useAPI<{ checks?: Check[] }>('/api/v1/doctor', { refreshMs: 30000 });
  const worst = doctor.data ? worstOf(doctor.data.checks ?? []) : null;
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navRef = useRef<HTMLElement | null>(null);

  const clearTimers = () => {
    if (openTimer.current) clearTimeout(openTimer.current);
    if (closeTimer.current) clearTimeout(closeTimer.current);
  };
  const scheduleOpen = (label: string) => {
    clearTimers();
    openTimer.current = setTimeout(() => setOpenGroup(label), OPEN_DELAY_MS);
  };
  const scheduleClose = () => {
    clearTimers();
    closeTimer.current = setTimeout(() => setOpenGroup(null), CLOSE_DELAY_MS);
  };

  useEffect(() => () => clearTimers(), []);
  useEffect(() => {
    if (!openGroup) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenGroup(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openGroup]);

  return (
    <nav className="nav" aria-label="Global" ref={navRef}>
      <div className="nav-inner">
        <button type="button" className="brand" onClick={() => setPage('overview')} aria-label="Shukra home">
          <img src="/shukra-mark.svg" alt="" className="brand-mark" />
          <span className="brand-name">Shukra</span>
        </button>
        <div className="navlinks">
          {groups.map((g) =>
            g.children ? (
              <div key={g.label} className="navgroup" onMouseEnter={() => scheduleOpen(g.label)} onMouseLeave={scheduleClose}>
                <button
                  type="button"
                  className={g.children.some((c) => c.page === page) || (g.label === 'Investigate' && page === 'vm') ? 'active' : ''}
                  aria-haspopup="true"
                  aria-expanded={openGroup === g.label}
                  onClick={() => setOpenGroup((cur) => (cur === g.label ? null : g.label))}
                >
                  {g.label}
                </button>
                <div className={`mega-panel${openGroup === g.label ? ' open' : ''}`} role="region" aria-label={g.label}>
                  <div className="mega-grid">
                    {g.children.filter((c) => canSee(c.page, who)).map((c) => (
                      <button
                        key={c.page}
                        type="button"
                        className={page === c.page ? 'active' : ''}
                        aria-current={page === c.page ? 'page' : undefined}
                        onClick={() => {
                          setPage(c.page);
                          setOpenGroup(null);
                        }}
                      >
                        <span className="mega-link-label">{c.label}</span>
                        <span className="mega-link-blurb">{c.blurb}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <button key={g.page} type="button" className={page === g.page ? 'active' : ''} aria-current={page === g.page ? 'page' : undefined} onClick={() => setPage(g.page as Page)}>
                {g.label}
              </button>
            ),
          )}
        </div>
        <div className="nav-actions">
          <button type="button" className="search-btn" onClick={onSearch} aria-label="Search the console" aria-keyshortcuts="Control+K Meta+K">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4.5 4.5" strokeLinecap="round" />
            </svg>
            <span>Search</span>
            <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd>
          </button>
          {worst && (
            <button type="button" className={`health-dot is-${worst}`} onClick={() => setPage('health')} aria-label={`Health: ${HEADLINE[worst]}`} title={HEADLINE[worst]}>
              <i />
            </button>
          )}
          <div
            className="theme-switch"
            role="radiogroup"
            aria-label="Appearance"
            onKeyDown={(e) => {
              const next = stepThemePref(themePref, e.key);
              if (!next) return;
              e.preventDefault();
              onThemePref(next);
              e.currentTarget.querySelector<HTMLElement>(`[data-pref="${next}"]`)?.focus();
            }}
          >
            {(['dark', 'light', 'system'] as ThemePref[]).map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={themePref === t}
                data-pref={t}
                tabIndex={themePref === t ? 0 : -1}
                aria-label={t === 'system' ? 'Match the system' : t === 'dark' ? 'Dark' : 'Light'}
                title={t === 'system' ? 'System' : t === 'dark' ? 'Dark' : 'Light'}
                className={themePref === t ? 'on' : ''}
                onClick={() => onThemePref(t)}
              >
                {t === 'dark' ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" /></svg>
                ) : t === 'light' ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
                ) : (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>
                )}
              </button>
            ))}
          </div>
          <AccountMenu who={who} onChangePassword={onChangePassword} onLogout={onLogout} /> {/* user accounts */}
        </div>
      </div>
    </nav>
  );
}
