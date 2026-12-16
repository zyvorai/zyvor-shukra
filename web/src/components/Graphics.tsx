// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useRef, useState } from 'react';
import { arcDash, countAt, onCircle, shares, spread } from '../motion';

function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** A whole number that counts up to its value when it first has one, and eases to a new one later. */
export function CountUp({ value, ms = 900 }: { value: number | undefined; ms?: number }) {
  const [shown, setShown] = useState<number | undefined>(value);
  const from = useRef(0);
  useEffect(() => {
    if (value === undefined || !Number.isFinite(value)) {
      setShown(undefined);
      return;
    }
    if (reducedMotion()) {
      setShown(value);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now: number) => {
      const t = (now - start) / ms;
      setShown(countAt(a, value, t));
      if (t < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <>{shown === undefined ? '—' : shown.toLocaleString('en-US')}</>;
}

/** A ring gauge: share of the outline filled, with the label in the middle. The arc draws itself. */
export function Ring({ share, label, sub }: { share: number; label: string; sub: string }) {
  const r = 42;
  const { dash, gap } = arcDash(share, r);
  return (
    <figure className="ring" aria-label={`${label} ${sub}`}>
      <svg viewBox="0 0 100 100" role="img" aria-hidden>
        <defs>
          <linearGradient id="ring-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffb36b" />
            <stop offset="1" stopColor="#ff5b1f" />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r={r} className="ring-track" />
        <circle
          cx="50"
          cy="50"
          r={r}
          className="ring-arc"
          style={{ ['--dash' as string]: `${dash} ${gap}` }}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <figcaption>
        <b>{label}</b>
        <span>{sub}</span>
      </figcaption>
    </figure>
  );
}

/** The host as a ring, and each VM it watches as a dot that orbits it. Names are in a legend, not on the dots. */
export function OrbitGraphic({ names }: { names: string[] }) {
  const shown = names.slice(0, 8);
  const angles = spread(shown.length, 20);
  return (
    <figure className="orbit" aria-label={`${names.length} virtual machine${names.length === 1 ? '' : 's'} watched from the host`}>
      <svg viewBox="0 0 320 320" role="img" aria-hidden>
        <defs>
          <radialGradient id="orbit-core" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#ffd9a8" />
            <stop offset="0.45" stopColor="#ff8a4a" />
            <stop offset="1" stopColor="#ff5b1f" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="orbit-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffc27a" />
            <stop offset="1" stopColor="#ff5b1f" />
          </linearGradient>
        </defs>
        <circle cx="160" cy="160" r="118" className="orbit-guide" />
        <circle cx="160" cy="160" r="78" className="orbit-guide" />
        <circle cx="160" cy="160" r="150" className="orbit-sweep" />
        <g className="orbit-spin slow">
          <circle cx="160" cy="160" r="118" className="orbit-host" strokeDasharray="540 200" />
        </g>
        <circle cx="160" cy="160" r="54" fill="url(#orbit-core)" className="orbit-core" />
        <circle cx="160" cy="160" r="9" fill="#ffe2bd" />
        <g className="orbit-spin">
          {shown.map((n, i) => {
            const p = onCircle(160, 160, i % 2 === 0 ? 118 : 78, angles[i]);
            return (
              <g key={n} className="orbit-vm" style={{ ['--i' as string]: i }}>
                <circle cx={p.x} cy={p.y} r="11" className="orbit-halo" />
                <circle cx={p.x} cy={p.y} r="5" className="orbit-dot" />
                <title>{n}</title>
              </g>
            );
          })}
        </g>
      </svg>
      {shown.length > 0 && (
        <figcaption>
          {shown.map((n) => (
            <span key={n}>{n}</span>
          ))}
          {names.length > shown.length && <span>+{names.length - shown.length}</span>}
        </figcaption>
      )}
    </figure>
  );
}

/** One bar split by thread role. It grows in from the left. */
export function RoleBar({ parts }: { parts: { label: string; n: number }[] }) {
  const w = shares(parts.map((p) => p.n));
  return (
    <div className="rolebar">
      <div className="rolebar-track" role="img" aria-label={parts.map((p) => `${p.label} ${p.n}`).join(', ')}>
        {parts.map((p, i) => (w[i] > 0 ? <span key={p.label} className={`seg seg-${i}`} style={{ width: `${w[i]}%`, ['--i' as string]: i }} /> : null))}
      </div>
      <ul>
        {parts.map((p, i) => (
          <li key={p.label}>
            <i className={`dot seg-${i}`} />
            {p.label} <b>{p.n}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
