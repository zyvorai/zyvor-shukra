// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useState } from 'react';
import { probe, setToken } from '../api';
import { fixtureMode } from '../fixtures';

export default function Login({ onLogin, initialError = '' }: { onLogin: () => void; initialError?: string }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError('');
    const result = await probe(password);
    setBusy(false);
    if (result === 'ok') {
      setToken(password);
      onLogin();
      return;
    }
    setToken('');
    setError(result === 'unauthorized' ? 'The API token was rejected.' : 'Could not reach shukrad. Check the URL and try again.');
  }

  const host = typeof window === 'undefined' ? '' : window.location.host;

  return (
    <main className="login-shell">
      <div className="login-glow" aria-hidden />
      <form className="login-stage" onSubmit={submit} noValidate>
        <img src="/shukra-mark.svg" alt="" className="login-logo" />
        <h1>Sign in to Shukra.</h1>
        <p className="login-lede">Every VM, from outside. Enter the API token for this daemon.</p>

        <div className={`login-field${error ? ' has-error' : ''}`}>
          <input
            id="login-token"
            type="password"
            value={password}
            placeholder=" "
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            autoFocus
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'login-error' : undefined}
          />
          <label htmlFor="login-token">API token</label>
          <button type="submit" className="login-go" disabled={!password || busy} aria-label={busy ? 'Checking the token' : 'Continue'}>
            {busy ? (
              <span className="login-spin" aria-hidden />
            ) : (
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            )}
          </button>
        </div>

        <p id="login-error" className="login-error" role="alert">
          {error}
        </p>

        <p className="login-foot">
          {fixtureMode && <span className="login-sample">This build shows sample data, not a live hypervisor.</span>}
          {host && (
            <span>
              Daemon <code>{host}</code>
            </span>
          )}
          <span>The token stays in this tab's memory and is never stored.</span>
        </p>
      </form>
    </main>
  );
}
