// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useMemo, useRef, useState } from 'react';
import CommandPalette, { ShortcutHelp } from './components/CommandPalette';
import Nav, { groups, type Page } from './components/Nav';
import PageHero, { type HeroTint } from './components/PageHero';
import Login from './components/Login';
import ChangePassword from './components/ChangePassword'; // user accounts
import Users from './pages/Users';
import { canSee, SESSION_ENDED, type Me } from './users';
import Actions from './pages/Actions';
import Policy from './pages/Policy';
import Advice from './pages/Advice';
import Contention from './pages/Contention';
import Overview from './pages/Overview';
import VMs from './pages/VMs';
import VMDetail from './pages/VMDetail';
import Health from './pages/Health';
import Live from './pages/Live';
import Baselines from './pages/Baselines';
import Recorder from './pages/Recorder';
import Explain from './pages/Explain';
import Compare from './pages/Compare'; // Compare two moments
import DepMap from './pages/DepMap';
import Timeline from './pages/Timeline'; // incident timeline
import { Block, Connections, Drops, KVM, Memory, Programs, Sched } from './pages/Traces';
import { Detections, Isolate } from './pages/Security';
import { token, setToken, me, logout } from './api';
import { GO_KEYS, isTypingTarget, type PaletteItem } from './palette';
import { buildHash, parseRoute } from './route';
import { applyThemePref, nextThemePref, readStoredThemePref, resolveTheme, systemPrefersDark, type ThemePref } from './theme';

const pages: Page[] = ['overview', 'vms', 'recorder', 'explain', 'kvm', 'sched', 'contention', 'advice', 'block', 'memory', 'programs', 'connections', 'drops', 'detections', 'actions', 'policy', 'isolate', 'vm', 'health', 'live', 'baselines', 'compare', 'map', 'timeline', 'users'];

function readRoute(): { page: Page; vm: string } {
  const r = parseRoute(window.location.hash, pages);
  return { page: r.page as Page, vm: r.vm };
}

const heroes: Partial<Record<Page, { eyebrow: string; title: string; lede: string; tint?: HeroTint }>> = {
  vms: { eyebrow: 'Investigate', title: 'Know the virtual machine.', lede: 'Name, UUID and the traced interface come from the host: the QEMU command line, or FluxVM\'s store.', tint: 'green' },
  recorder: { eyebrow: 'Investigate', title: 'Replay the last minute.', lede: 'A bounded ring per VM. Spikes, not every KVM exit.', tint: 'purple' },
  explain: { eyebrow: 'Investigate', title: 'Why is this VM slow?', lede: 'Only the evidence this build collected. Missing signals stay listed.', tint: 'amber' },
  compare: { eyebrow: 'Investigate', title: 'What changed?', lede: 'Pick a VM and two moments. The numbers that moved most come first, each with a plain sentence. Only what the daemon stored for each moment is used.', tint: 'amber' }, // Compare two moments
  timeline: { eyebrow: 'Investigate', title: 'What happened, and when.', lede: 'One lane per VM on a shared time axis. Every mark has a shape and a word, and opens to the evidence behind it.', tint: 'purple' }, // incident timeline
  kvm: { eyebrow: 'Diagnostics', title: 'KVM exits, counted.', lede: 'Exit counts, how long the host spends handling them, and which reasons cost the most. Not one event per exit.', tint: 'green' },
  sched: { eyebrow: 'Diagnostics', title: 'Scheduler delay.', lede: 'On-CPU time and run-queue delay for QEMU threads, which thread is slow, and how long the vCPUs were taken off a host CPU and by whom.', tint: 'amber' },
  contention: { eyebrow: 'Diagnostics', title: 'Who took whose CPU.', lede: 'Which VM preempted which, how much of a VM\'s preemption it accounts for, and what that VM was doing meanwhile. The host\'s view, not the guest\'s steal counter.', tint: 'red' },
  advice: { eyebrow: 'Diagnostics', title: 'Right-sized?', lede: 'Idle VMs with more vCPUs than they use, and busy ones that are not getting the CPU they want. Advice for a person, with the numbers and how sure it is.', tint: 'green' },
  block: { eyebrow: 'Diagnostics', title: 'Block latency.', lede: 'Service time and queue time, requests, bytes, errors and the latency distribution, from the QEMU I/O thread.', tint: 'amber' },
  memory: { eyebrow: 'Diagnostics', title: 'Host memory pressure.', lede: 'Direct reclaim stalls and OOM kills of the VMM process. Not the guest\'s own memory.', tint: 'amber' },
  programs: { eyebrow: 'Diagnostics', title: 'What is attached.', lede: 'kvm, sched, block, mem, net, vmm, tap and drops. Detached is an honest state.', tint: 'green' },
  connections: { eyebrow: 'Network', title: 'Host connections.', lede: "QEMU's own connects, and the guest's own on its tap when the tap program is attached.", tint: 'purple' },
  drops: { eyebrow: 'Network', title: 'Where packets die.', lede: "What the kernel dropped on each VM's tap and why, with Shukra's own isolation subtracted. Another program dropping traffic shows up here.", tint: 'red' },
  detections: { eyebrow: 'Security', title: 'New destinations.', lede: 'Rule hits. A detection only notices. Isolating is a separate, deliberate step.', tint: 'red' },
  actions: { eyebrow: 'Security', title: 'Decide what happens.', lede: 'What responses proposed or did when a detection fired. A proposal changes nothing until a person approves it, and lapses if nobody does.', tint: 'red' },
  policy: { eyebrow: 'Security', title: 'Where a VM may connect.', lede: 'The networks each VM may start connections to. Audit first: it drops nothing. Enforcing reverts unless someone confirms.', tint: 'red' },
  live: { eyebrow: 'Investigate', title: 'Watch it happen.', lede: 'Events as the daemon records them. Pause to read, search to narrow, and the feed reconnects by itself if the daemon restarts.', tint: 'purple' },
  health: { eyebrow: 'Diagnostics', title: 'Is Shukra itself healthy?', lede: 'The daemon checks its own programs, permissions and settings, and says what to do about each one that is not fine.', tint: 'green' },
  baselines: { eyebrow: 'Security', title: 'What is normal here.', lede: 'Each VM learns the networks it reaches, the sites it looks up and who connects in. After the learning period a first sighting raises an alert.', tint: 'amber' },
  map: { eyebrow: 'Network', title: 'Who connects to what.', lede: 'Each VM, the networks and sites it reaches, and how often. Edges that are new to the VM\'s baseline or had connects dropped are marked. Dashed lines are the QEMU process\'s own, not the guest\'s.', tint: 'purple' },
  users: { eyebrow: 'Security', title: 'Who can sign in.', lede: 'Accounts for people, each an admin or read-only. Passwords are never shown, and removing an account ends its sessions at once.', tint: 'purple' }, // user accounts
  isolate: { eyebrow: 'Security', title: 'Hold the VM.', lede: "Drops the VM's tap traffic except your management allow list. Nothing happens until you confirm.", tint: 'red' },
};

export default function App() {
  const [route, setRoute] = useState(readRoute);
  const page = route.page;
  const [loggedIn, setLoggedIn] = useState(() => Boolean(token()));
  const [authError, setAuthError] = useState('');
  const [themePref, setThemePrefState] = useState<ThemePref>(() => {
    const t = readStoredThemePref();
    applyThemePref(t);
    return t;
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [who, setWho] = useState<Me | null>(null); // user accounts: who is signed in
  const [passwordOpen, setPasswordOpen] = useState(false);

  function setThemePref(t: ThemePref) {
    applyThemePref(t);
    setThemePrefState(t);
  }

  function setPage(p: Page) {
    window.location.hash = buildHash(p);
    setRoute({ page: p, vm: '' });
  }

  function openVM(name: string) {
    window.location.hash = buildHash('vm', name);
    setRoute({ page: 'vm', vm: name });
  }

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // System follows the OS while it stays selected, including when the OS flips at sunset.
  useEffect(() => {
    if (themePref !== 'system' || typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => document.documentElement.setAttribute('data-theme', resolveTheme('system', systemPrefersDark()));
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [themePref]);

  const whoRef = useRef<Me | null>(null);
  whoRef.current = who;
  // After sign-in, ask the daemon who this is (user, role, and whether by key or by account).
  useEffect(() => {
    if (!loggedIn) return;
    let stop = false;
    me().then((m) => !stop && setWho(m)).catch(() => {});
    return () => {
      stop = true;
    };
  }, [loggedIn]);

  async function signOut() {
    try {
      await logout();
    } catch {
      /* ending the session at the daemon is best effort */
    }
    setToken('');
    setWho(null);
    setLoggedIn(false);
  }

  useEffect(() => {
    const onExpired = () => {
      setAuthError(whoRef.current?.via === 'user' ? SESSION_ENDED : 'The daemon rejected the API token.');
      setWho(null);
      setLoggedIn(false);
    };
    window.addEventListener('shukra-auth-expired', onExpired);
    return () => window.removeEventListener('shukra-auth-expired', onExpired);
  }, []);

  // Keyboard: Cmd/Ctrl+K or "/" searches, "g" then a letter goes to a page, "t" cycles the theme, "?" lists them.
  useEffect(() => {
    if (!loggedIn) return;
    let armed = 0;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setHelpOpen(false);
        setPaletteOpen((o) => !o);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target) || paletteOpen || helpOpen) return;
      const now = Date.now();
      if (armed && now - armed < 1200) {
        armed = 0;
        const target = GO_KEYS[e.key.toLowerCase()];
        if (target) {
          e.preventDefault();
          setPage(target as Page);
        }
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        setPaletteOpen(true);
      } else if (e.key === '?') {
        e.preventDefault();
        setHelpOpen(true);
      } else if (e.key === 't') {
        setThemePref(nextThemePref(themePref));
      } else if (e.key === 'g') {
        armed = now;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loggedIn, paletteOpen, helpOpen, themePref]);

  const paletteItems = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];
    for (const g of groups) {
      if (g.page) out.push({ id: `page:${g.page}`, group: 'Pages', label: g.label, hint: 'Overview of the host' });
      for (const c of (g.children || []).filter((c) => canSee(c.page, who))) out.push({ id: `page:${c.page}`, group: 'Pages', label: c.label, hint: c.blurb, keywords: g.label });
    }
    out.push(
      { id: 'act:theme', group: 'Actions', label: 'Switch appearance', hint: 'Cycle dark, light and system', keywords: 'theme dark light mode' },
      { id: 'act:help', group: 'Actions', label: 'Keyboard shortcuts', hint: 'List every shortcut', keywords: 'keys help' },
      { id: 'act:logout', group: 'Actions', label: 'Log out', hint: 'Forget the API token', keywords: 'sign out' },
    );
    return out;
  }, [who]);

  function runPalette(id: string) {
    setPaletteOpen(false);
    if (id.startsWith('page:')) setPage(id.slice(5) as Page);
    else if (id.startsWith('vm:')) openVM(id.slice(3));
    else if (id === 'act:theme') setThemePref(nextThemePref(themePref));
    else if (id === 'act:help') setHelpOpen(true);
    else if (id === 'act:logout') void signOut();
  }

  if (!loggedIn) {
    return <Login initialError={authError} onLogin={() => { setAuthError(''); setLoggedIn(true); }} />;
  }

  const body = {
    overview: <Overview />,
    vms: <VMs open={openVM} />,
    vm: <VMDetail name={route.vm} go={(p) => setPage(p as Page)} />,
    recorder: <Recorder />,
    explain: <Explain />,
    kvm: <KVM />,
    sched: <Sched />,
    contention: <Contention open={openVM} />,
    advice: <Advice />,
    block: <Block />,
    memory: <Memory />,
    programs: <Programs />,
    connections: <Connections />,
    drops: <Drops />,
    detections: <Detections />,
    actions: <Actions />,
    policy: <Policy />,
    isolate: <Isolate />,
    health: <Health />,
    live: <Live />,
    baselines: <Baselines />,
    compare: <Compare />, // Compare two moments
    map: <DepMap />,
    timeline: <Timeline />, // incident timeline
    users: <Users who={who} />, // user accounts
  }[page];
  const hero = heroes[page];

  return (
    <>
      <Nav
        page={page}
        setPage={setPage}
        themePref={themePref}
        onThemePref={setThemePref}
        onSearch={() => setPaletteOpen(true)}
        who={who}
        onChangePassword={() => setPasswordOpen(true)}
        onLogout={() => void signOut()}
      />
      <main>
        <div key={page}>
          {page !== 'overview' && hero && <PageHero eyebrow={hero.eyebrow} title={hero.title} lede={hero.lede} tint={hero.tint} />}
          {body}
        </div>
      </main>
      {paletteOpen && <CommandPalette items={paletteItems} onRun={runPalette} onClose={() => setPaletteOpen(false)} />}
      {passwordOpen && <ChangePassword onClose={() => setPasswordOpen(false)} />}
      {helpOpen && <ShortcutHelp onClose={() => setHelpOpen(false)} />}
    </>
  );
}
