// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import HostBanner from '../components/HostBanner';
import LatencyHist from '../components/LatencyHist';
import FlowFilterBar from '../components/FlowFilterBar';
import FlowPanel from '../components/FlowPanel';
import { useEffect, useState } from 'react';
import { type Ev, newestFirst, NO_VM, page, PAGE } from '../eventView';
import { applyFilters, chipsFor, EMPTY_FILTER, eventKey, type FilterState, fromQuery, isActive, toQuery } from '../flowFilter';
import { buildHash, hashParams } from '../route';
import { fmtBytes, fmtNs } from '../hist';
import { LIVE_MS, useAPI } from '../useAPI';

type Row = Record<string, unknown>;

function ns(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? fmtNs(n) : '—';
}

function bytes(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? fmtBytes(n) : '—';
}

function buckets(row: Row, key: string): number[] | undefined {
  const v = row[key];
  return Array.isArray(v) ? (v as number[]) : undefined;
}

// Reasons come with a name only where the daemon knows the numbering for this CPU.
function reasons(v: unknown) {
  if (!Array.isArray(v) || v.length === 0) return '—';
  return (v as Row[]).map((r) => `${r.name ?? '#' + String(r.reason)} ${ns(r.totalNs)}`).join(', ');
}

export function KVM() {
  const { data, err } = useAPI<{ rows: Row[] }>('/api/v1/trace/kvm', { refreshMs: LIVE_MS });
  return (
    <div>
      <Trace
        title="KVM exits"
        err={err}
        rows={data?.rows}
        cols={['vm', 'exits', 'entries', 'mmio', 'pio', 'exitLatencyP50Ns', 'exitLatencyP99Ns', 'topReasonsByTime']}
        format={{ exitLatencyP50Ns: ns, exitLatencyP99Ns: ns, topReasonsByTime: reasons }}
      >
        {(data?.rows || []).map((r) => (
          <LatencyHist key={String(r.vm)} title={`${String(r.vm)} · exit handling time`} buckets={buckets(r, 'exitLatencyHist')} unit="exits" />
        ))}
      </Trace>
    </div>
  );
}

export function Sched() {
  const { data, err } = useAPI<{ rows: Row[]; threads?: Row[] }>('/api/v1/trace/sched?threads=1', { refreshMs: LIVE_MS });
  return (
    <div>
      <Trace
        title="Scheduler"
        err={err}
        rows={data?.rows}
        cols={['vm', 'onCpuNs', 'wakeupDelayNs', 'wakeupCount', 'wakeupDelayP50Ns', 'wakeupDelayP99Ns', 'vcpuPreemptedNs', 'vcpuPreemptions', 'topPreemptors']}
        format={{
          onCpuNs: ns,
          wakeupDelayNs: ns,
          wakeupDelayP50Ns: ns,
          wakeupDelayP99Ns: ns,
          vcpuPreemptedNs: ns,
          topPreemptors: (v) => ((v as { who: string; ns: number }[] | undefined) || []).map((p) => `${p.who} ${ns(p.ns)}`).join(', ') || '—',
        }}
      >
        {(data?.rows || []).map((r) => (
          <LatencyHist key={String(r.vm)} title={`${String(r.vm)} · run-queue delay`} buckets={buckets(r, 'wakeupHist')} unit="wakeups" />
        ))}
      </Trace>
      {data?.threads && data.threads.length > 0 && (
        <Trace
          title="Threads"
          err=""
          rows={data.threads}
          cols={['vm', 'role', 'comm', 'tid', 'onCpuNs', 'wakeupCount', 'wakeupDelayP99Ns', 'preemptedNs']}
          format={{ onCpuNs: ns, wakeupDelayP99Ns: ns, preemptedNs: ns }}
        />
      )}
    </div>
  );
}

export function Block() {
  const { data, err } = useAPI<{ rows: Row[] }>('/api/v1/trace/block', { refreshMs: LIVE_MS });
  return (
    <Trace
      title="Block latency"
      err={err}
      rows={data?.rows}
      cols={['vm', 'readOps', 'writeOps', 'readBytes', 'writeBytes', 'readP99Ns', 'queueReadP99Ns', 'writeP99Ns', 'queueWriteP99Ns', 'readErrors', 'writeErrors']}
      format={{ readBytes: bytes, writeBytes: bytes, readP99Ns: ns, queueReadP99Ns: ns, writeP99Ns: ns, queueWriteP99Ns: ns }}
    >
      {(data?.rows || []).flatMap((r) => [
        <LatencyHist key={`${String(r.vm)}-r`} title={`${String(r.vm)} · read latency`} buckets={buckets(r, 'readHist')} unit="requests" />,
        <LatencyHist key={`${String(r.vm)}-w`} title={`${String(r.vm)} · write latency`} buckets={buckets(r, 'writeHist')} unit="requests" />,
      ])}
    </Trace>
  );
}

export function Memory() {
  const { data, err } = useAPI<{ rows: Row[]; note?: string }>('/api/v1/trace/memory', { refreshMs: LIVE_MS });
  return (
    <Trace
      title="Direct reclaim and OOM"
      err={err}
      rows={data?.rows}
      cols={['vm', 'reclaimCount', 'reclaimNs', 'reclaimP99Ns', 'oomKills']}
      format={{ reclaimNs: ns, reclaimP99Ns: ns }}
      empty={data?.note || 'No direct reclaim or OOM has been seen for a VMM process.'}
    >
      {(data?.rows || []).map((r) => (
        <LatencyHist key={String(r.vm)} title={`${String(r.vm)} · direct reclaim`} buckets={buckets(r, 'reclaimHist')} unit="stalls" />
      ))}
    </Trace>
  );
}

export function Drops() {
  const { data, err } = useAPI<{ measured: boolean; taps: Row[]; rows: Row[] }>('/api/v1/trace/drops', { refreshMs: LIVE_MS });
  if (data && !data.measured) {
    return (
      <section className="card">
        <p className="eyebrow">TRACE</p>
        <h3>Packets the kernel dropped on VM taps</h3>
        <p className="empty-state">The drops program is not measuring, so nothing can be said about drops. The Programs page says why. Shukra does not show a zero it did not measure.</p>
      </section>
    );
  }
  return (
    <>
      <Trace
        title="Packets the kernel dropped on VM taps"
        err={err}
        rows={data?.taps}
        cols={['vm', 'tap', 'kernelDrops', 'shukraDropped', 'otherDrops', 'guestNotReading']}
      />
      <Trace title="By reason" err="" rows={data?.rows} cols={['vm', 'tap', 'reason', 'count', 'location']} />
      <p className="hint">
        Shukra&apos;s own isolation drops show up as TC_INGRESS or TC_EGRESS, and are subtracted: <b>other drops</b> is what something else did. A full queue means the guest is not reading its NIC.
      </p>
    </>
  );
}

export function Programs() {
  const { data, err } = useAPI<{ programs: Row[] }>('/api/v1/programs', { refreshMs: LIVE_MS });
  return <Trace title="Programs" err={err} rows={data?.programs} cols={['name', 'status', 'detail']} />;
}

/**
 * A table of events, newest first, that shows PAGE rows and says how many more there are. A long list is the
 * normal case on a busy host, so the count is always stated and nothing is silently cut off.
 */
export function LimitedTrace({ title, rows, cols, format, filtered, onRowClick, selectedKey }: { title: string; rows: Row[]; cols: string[]; format?: Record<string, (v: unknown) => string>; filtered: boolean; onRowClick?: (row: Row) => void; selectedKey?: string }) {
  const [limit, setLimit] = useState(PAGE);
  const p = page(newestFirst(rows as Ev[]), limit);
  return (
    <Trace
      title={`${title} (${p.total})`}
      err=""
      rows={p.shown}
      cols={cols}
      format={format}
      onRowClick={onRowClick}
      selectedKey={selectedKey}
      empty={filtered ? 'Nothing matches this filter.' : 'None seen yet.'}
    >
      {p.total > 0 && (
        <p className="hint">
          Showing the newest {p.shown.length} of {p.total}.{' '}
          {p.more > 0 && (
            <button type="button" onClick={() => setLimit(limit + PAGE)}>
              Show {Math.min(PAGE, p.more)} more
            </button>
          )}
        </p>
      )}
    </Trace>
  );
}

const TABLE_KINDS = new Set(['tcp_connect', 'tcp_retransmit', 'guest_connect', 'guest_flow', 'guest_inbound', 'guest_dns', 'guest_tls']);
const vmCell = (v: unknown) => String((v as { name?: string } | undefined)?.name ?? '—');
const droppedCell = (v: unknown) => (v ? 'dropped' : '—');
const yesCell = (v: unknown) => (v ? 'yes' : '—');

export function Connections() {
  const { data, err } = useAPI<{ events: Row[] }>('/api/v1/events', { refreshMs: LIVE_MS });
  const tap = useAPI<{ rows: Row[] }>('/api/v1/trace/tap', { refreshMs: LIVE_MS });
  const [filter, setFilter] = useState<FilterState>(() => (typeof window === 'undefined' ? EMPTY_FILTER : fromQuery(hashParams(window.location.hash))));
  const [open, setOpen] = useState<Row | null>(null);
  // The filter lives in the URL hash so a filtered view can be shared and survives a reload. replaceState does
  // not fire hashchange and does not pile up history entries on every keystroke.
  function change(f: FilterState) {
    setFilter(f);
    const h = '#' + buildHash('connections', '', toQuery(f));
    window.history.replaceState(null, '', window.location.pathname + window.location.search + h);
  }
  useEffect(() => {
    const onHash = () => setFilter(fromQuery(hashParams(window.location.hash)));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // Only the kinds these tables show count towards the chips and the "N of M".
  const shown = (data?.events || []).filter((e) => TABLE_KINDS.has(String(e.kind)));
  const all = applyFilters(shown, filter);
  const host = all.filter((e) => e.kind === 'tcp_connect' || e.kind === 'tcp_retransmit');
  const guest = all.filter((e) => e.kind === 'guest_connect' || e.kind === 'guest_flow' || e.kind === 'guest_inbound');
  const names = all.filter((e) => e.kind === 'guest_dns');
  const hellos = all.filter((e) => e.kind === 'guest_tls');
  const filtered = isActive(filter);
  const selectedKey = open ? eventKey(open) : undefined;
  const click = { onRowClick: (r: Row) => setOpen(open && eventKey(open) === eventKey(r) ? null : r), selectedKey };
  return (
    <div>
      <HostBanner />
      <FlowFilterBar chips={chipsFor(shown, filter)} filter={filter} onChange={change} matching={all.length} total={shown.length} />
      {err && <p className="warning">{err}</p>}
      <LimitedTrace title="Host connections" rows={host} cols={['ts', 'kind', 'dst', 'dport', 'attribution', 'guest_attributed']} filtered={filtered} {...click} />
      {(guest.length > 0 || filtered) && (
        <LimitedTrace
          title="Guest connections, connections into the guest, and UDP flows (seen on the VM tap)"
          rows={guest}
          cols={['ts', 'vm', 'kind', 'proto', 'src', 'dst', 'dport', 'blocked', 'attribution', 'guest_attributed']}
          format={{ vm: vmCell, blocked: droppedCell }}
          filtered={filtered}
          {...click}
        />
      )}
      {(names.length > 0 || filtered) && (
        <LimitedTrace
          title="Names the guest looked up (DNS over UDP port 53, seen on the VM tap)"
          rows={names}
          cols={['ts', 'vm', 'dns_name', 'qtype', 'src', 'dst', 'blocked']}
          format={{ vm: vmCell, blocked: droppedCell }}
          filtered={filtered}
          {...click}
        />
      )}
      {(hellos.length > 0 || filtered) && (
        <LimitedTrace
          title="Server names the guest asked for (TLS ClientHello, seen on the VM tap)"
          rows={hellos}
          cols={['ts', 'vm', 'sni', 'alpn', 'tls_version', 'dst', 'dport', 'ja3', 'ech', 'tls_truncated', 'blocked']}
          format={{ vm: vmCell, blocked: droppedCell, ech: yesCell, tls_truncated: yesCell }}
          filtered={filtered}
          {...click}
        />
      )}
      {tap.data && tap.data.rows.length > 0 && (
        <Trace
          title="Guest TCP connections: what became of them (per tap)"
          err={tap.err}
          rows={tap.data.rows.filter((r) => filter.vm.length === 0 || filter.vm.some((v) => v !== NO_VM && r.vm === v))}
          cols={['vm', 'tap', 'outSyn', 'outAccepted', 'outRefused', 'outTimedOut', 'outBlocked', 'handshakeP50Ns', 'handshakeP99Ns', 'inSyn', 'inAccepted', 'inRefused', 'inIgnored']}
          format={{ handshakeP50Ns: ns, handshakeP99Ns: ns }}
          empty="No tap for this selection."
        />
      )}
      {open && <FlowPanel event={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** A column title from its field name. A duration that is shown with its unit (1.2 ms) drops the trailing Ns. */
export function header(c: string, withUnit: boolean) {
  const name = withUnit ? c.replace(/Ns$/, '') : c;
  return name.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}

function Trace({
  title,
  err,
  rows,
  cols,
  format = {},
  empty,
  onRowClick,
  selectedKey,
  children,
}: {
  title: string;
  err: string;
  rows?: Row[];
  cols: string[];
  format?: Record<string, (v: unknown) => string>;
  /** What to say when there are no rows, if that is not "the programs may be detached". */
  empty?: string;
  /** Makes each row a button that opens that row's event; selectedKey marks the open one. */
  onRowClick?: (row: Row) => void;
  selectedKey?: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="card">
      <p className="eyebrow">TRACE</p>
      <h3>{title}</h3>
      {err && <p className="warning">{err}</p>}
      {rows && rows.length === 0 && <p className="empty-state">{empty ?? 'No rows. Programs may be detached, and Shukra does not invent counters.'}</p>}
      {rows && rows.length > 0 && (
        <div className="investigation-table">
          <table>
            <thead>
              <tr>
                {cols.map((c) => (
                  <th key={c}>{header(c, Boolean(format[c]))}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr
                  key={i}
                  className={onRowClick && selectedKey === eventKey(row) ? 'is-selected' : undefined}
                  {...(onRowClick
                    ? {
                        tabIndex: 0,
                        'aria-current': selectedKey === eventKey(row) ? 'true' : undefined,
                        onClick: () => onRowClick(row),
                        onKeyDown: (k: React.KeyboardEvent) => {
                          if (k.key === 'Enter' || k.key === ' ') {
                            k.preventDefault();
                            onRowClick(row);
                          }
                        },
                      }
                    : {})}
                >
                  {cols.map((c) => (
                    <td key={c}>{format[c] ? format[c](row[c]) : String(row[c] ?? '—')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {children}
    </section>
  );
}
