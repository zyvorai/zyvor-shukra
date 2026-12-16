// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useRef, useState } from 'react';
import { changePassword } from '../api';
import { errorText, PASSWORD_RULES, validatePasswordChange } from '../users';

/** A dialog to change your own password. The passwords stay in this component's state and are sent once. */
export default function ChangePassword({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [tried, setTried] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement | null>(null);
  const problems = validatePasswordChange({ current, next, confirm });

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    first.current?.focus();
    return () => previous?.focus?.();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    setError('');
    if (Object.keys(problems).length > 0 || busy) return;
    setBusy(true);
    try {
      await changePassword(current, next);
      setDone(true);
      setCurrent('');
      setNext('');
      setConfirm('');
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }

  const field = (id: string, label: string, value: string, set: (v: string) => void, problem: string | undefined, auto: string, ref?: React.Ref<HTMLInputElement>) => (
    <div className="dialog-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} ref={ref} type="password" value={value} onChange={(e) => set(e.target.value)} autoComplete={auto} aria-invalid={tried && problem ? true : undefined} aria-describedby={tried && problem ? `${id}-err` : undefined} />
      {tried && problem && (
        <p id={`${id}-err`} className="field-error">
          {problem}
        </p>
      )}
    </div>
  );

  return (
    <div className="palette-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="palette dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cp-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
        }}
      >
        <form onSubmit={submit} noValidate>
          <h2 id="cp-title">Change password</h2>
          {done ? (
            <>
              <p role="status">Your password was changed.</p>
              <div className="dialog-actions">
                <button type="button" className="primary" onClick={onClose} autoFocus>
                  Done
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="hint">{PASSWORD_RULES}</p>
              {field('cp-current', 'Current password', current, setCurrent, problems.current, 'current-password', first)}
              {field('cp-new', 'New password', next, setNext, problems.next, 'new-password')}
              {field('cp-confirm', 'Confirm new password', confirm, setConfirm, problems.confirm, 'new-password')}
              <p className="field-error" role="alert">
                {error}
              </p>
              <div className="dialog-actions">
                <button type="button" onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="primary" disabled={busy}>
                  {busy ? 'Saving' : 'Change password'}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
