// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { fixture, fixtureMode } from './fixtures';
import { token } from './api';

export type SSEMessage = { id: string; event: string; data: string };

/**
 * Splits the text read so far into whole server-sent messages and the unfinished tail. A message ends at a
 * blank line. Comment lines (": keepalive") are dropped. Both \n and \r\n line ends are accepted.
 */
export function parseSSE(buffer: string): { messages: SSEMessage[]; rest: string } {
  const text = buffer.replace(/\r\n/g, '\n');
  const parts = text.split('\n\n');
  const rest = parts.pop() ?? '';
  const messages: SSEMessage[] = [];
  for (const part of parts) {
    let id = '';
    let event = 'message';
    const data: string[] = [];
    for (const line of part.split('\n')) {
      if (line === '' || line.startsWith(':')) continue;
      const i = line.indexOf(':');
      const field = i < 0 ? line : line.slice(0, i);
      const value = i < 0 ? '' : line.slice(i + 1).replace(/^ /, '');
      if (field === 'id') id = value;
      else if (field === 'event') event = value;
      else if (field === 'data') data.push(value);
    }
    if (data.length > 0) messages.push({ id, event, data: data.join('\n') });
  }
  return { messages, rest };
}

/** Keeps the newest max items, newest first. */
export function pushBounded<T>(list: T[], items: T[], max: number): T[] {
  return [...items.slice().reverse(), ...list].slice(0, max);
}

/** The delay before reconnecting after n failures in a row: 1s, 2s, 4s ... capped at 15s. */
export function backoffMs(n: number): number {
  return Math.min(15000, 1000 * Math.pow(2, Math.max(0, n)));
}

export type LiveEvent = Record<string, unknown> & { seq?: number };

/**
 * Follows /api/v1/stream until the signal aborts, reconnecting from the last id it saw. A browser
 * EventSource cannot send the bearer header, so this reads the response body itself.
 */
export async function followStream(opts: { vm: string; signal: AbortSignal; onEvent: (e: LiveEvent) => void; onState: (s: 'connecting' | 'live' | 'retrying') => void }) {
  if (fixtureMode) return followFixture(opts);
  let since = 0;
  let failures = 0;
  while (!opts.signal.aborted) {
    opts.onState(failures === 0 ? 'connecting' : 'retrying');
    try {
      const q = new URLSearchParams();
      if (opts.vm) q.set('vm', opts.vm);
      if (since > 0) q.set('since', String(since));
      const res = await fetch(`/api/v1/stream?${q.toString()}`, { headers: { Authorization: 'Bearer ' + token(), Accept: 'text/event-stream' }, signal: opts.signal });
      if (res.status === 401) {
        window.dispatchEvent(new Event('shukra-auth-expired'));
        return;
      }
      if (!res.ok || !res.body) throw new Error(String(res.status));
      failures = 0;
      opts.onState('live');
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const { messages, rest } = parseSSE(buf + dec.decode(value, { stream: true }));
        buf = rest;
        for (const m of messages) {
          if (m.event !== 'event') continue;
          try {
            const e = JSON.parse(m.data) as LiveEvent;
            if (typeof e.seq === 'number') since = Math.max(since, e.seq);
            opts.onEvent(e);
          } catch {
            /* a malformed message is skipped, not fatal */
          }
        }
      }
    } catch {
      if (opts.signal.aborted) return;
    }
    failures += 1;
    await new Promise((r) => setTimeout(r, backoffMs(failures - 1)));
  }
}

/** Sample mode: replays the fixture events, one every couple of seconds, so the page has something to show. */
async function followFixture(opts: { vm: string; signal: AbortSignal; onEvent: (e: LiveEvent) => void; onState: (s: 'connecting' | 'live' | 'retrying') => void }) {
  opts.onState('live');
  const pool = fixture.events.filter((e) => !opts.vm || e.vm.name === opts.vm);
  let i = 0;
  let seq = 1000;
  while (!opts.signal.aborted && pool.length > 0) {
    await new Promise((r) => setTimeout(r, 1800));
    if (opts.signal.aborted) return;
    const e = pool[i++ % pool.length];
    opts.onEvent({ ...e, seq: seq++, ts: new Date().toISOString().replace(/\.\d+Z$/, 'Z') });
  }
}
