// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useState } from 'react';
import { authMethods, loginUser, probe, setToken } from '../api';
import { fixtureMode } from '../fixtures';
import { errorText, type AuthMethods } from '../users';

type Mode = 'password' | 'token';

const arrow = (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/** What to do when you cannot sign in. Says nothing secret: a sample build shows its published sample values only. */
export function SignInHelp({ sample }: { sample: boolean }) {
  return (
    <details className="login-help">
      <summary>Need help signing in?</summary>
      {sample ? (
        <div>
          <p>
            This build shows sample data. Sign in as <code>admin</code> with the password <code>shukra</code>, or as <code>viewer</code> (read-only) with the same password. Or use the API token <code>shukra</code>.
          </p>
        </div>
      ) : (
        <div>
          <p>There is no default admin password. Accounts are created by an admin.</p>
          <p>
            If there are no accounts yet, the first admin is created on the hypervisor with the daemon's API key: <code>shukractl user add &lt;name&gt; --role admin</code>.
          </p>
          <p>
            The API key is the <code>SHUKRA_API_KEY</code> the daemon was started with, or the contents of <code>~/.shukra/api-key</code> on that host.
          </p>
          <p>If the daemon was started without one it uses a well-known dev token and says so in its log. Set your own key before exposing it.</p>
        </div>
      )}
    </details>
  );
}

export default function Login({
  onLogin,
  initialError = '',
  initialMethods = null,
  initialMode,
}: {
  onLogin: () => void;
  initialError?: string;
  /** For tests: the answer authMethods() would give. */
  initialMethods?: AuthMethods | null;
  initialMode?: Mode;
}) {
  const [methods, setMethods] = useState<AuthMethods | null>(initialMethods);
  const [mode, setMode] = useState<Mode>(initialMode ?? (initialMethods?.password ? 'password' : 'token'));
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stop = false;
    authMethods()
      .then((m) => {
        if (stop) return;
        setMethods(m);
        if (m.password) setMode('password');
      })
      .catch(() => {
        /* No answer: stay on the token form, which always works. */
      });
    return () => {
      stop = true;
    };
  }, []);

  const canSwitch = methods?.password === true;
  const typed = mode === 'password' ? username.trim() !== '' && password !== '' : password !== '';

  function switchTo(next: Mode) {
    setMode(next);
    setPassword('');
    setUsername('');
    setError('');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!typed || busy) return;
    setBusy(true);
    setError('');
    if (mode === 'password') {
      try {
        await loginUser(username.trim(), password);
        setBusy(false);
        onLogin();
      } catch (err) {
        setBusy(false);
        setToken('');
        setError(errorText(err));
      }
      return;
    }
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
  const invalid = error ? true : undefined;
  const described = error ? 'login-error' : undefined;

  return (
    <main className="login-shell">
      <div className="login-glow" aria-hidden />
      <form className="login-stage" onSubmit={submit} noValidate>
        <img src="/shukra-mark.svg" alt="" className="login-logo" />
        <h1>Sign in to Shukra.</h1>
        <p className="login-lede">{mode === 'password' ? 'Every VM, from outside. Sign in with your username and password.' : 'Every VM, from outside. Enter the API token for this daemon.'}</p>

        {methods?.bootstrap && (
          <p className="login-note">
            No accounts yet. Create the first admin with <code>shukractl user add</code>.
          </p>
        )}

        {mode === 'password' && (
          <div className={`login-field${error ? ' has-error' : ''}`}>
            <input
              id="login-username"
              type="text"
              value={username}
              placeholder=" "
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              aria-invalid={invalid}
              aria-describedby={described}
            />
            <label htmlFor="login-username">Username</label>
          </div>
        )}

        <div className={`login-field${error ? ' has-error' : ''}${mode === 'password' ? ' login-field-next' : ''}`}>
          <input
            id={mode === 'password' ? 'login-password' : 'login-token'}
            type="password"
            value={password}
            placeholder=" "
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'password' ? 'current-password' : 'off'}
            autoFocus={mode === 'token'}
            aria-invalid={invalid}
            aria-describedby={described}
          />
          <label htmlFor={mode === 'password' ? 'login-password' : 'login-token'}>{mode === 'password' ? 'Password' : 'API token'}</label>
          <button type="submit" className="login-go" disabled={!typed || busy} aria-label={busy ? (mode === 'password' ? 'Signing in' : 'Checking the token') : 'Continue'}>
            {busy ? <span className="login-spin" aria-hidden /> : arrow}
          </button>
        </div>

        <p id="login-error" className="login-error" role="alert">
          {error}
        </p>

        {canSwitch && (
          <button type="button" className="login-switch" onClick={() => switchTo(mode === 'password' ? 'token' : 'password')}>
            {mode === 'password' ? 'Use an API token instead' : 'Sign in with a username'}
          </button>
        )}

        <SignInHelp sample={fixtureMode} />

        <p className="login-foot">
          {fixtureMode && <span className="login-sample">This build shows sample data, not a live hypervisor.</span>}
          {host && (
            <span>
              Daemon <code>{host}</code>
            </span>
          )}
          <span>{mode === 'password' ? "Your password is sent once to sign in. The session stays in this tab's memory and is never stored." : "The token stays in this tab's memory and is never stored."}</span>
        </p>
      </form>
    </main>
  );
}
