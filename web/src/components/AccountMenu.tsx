// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useRef, useState } from 'react';
import { accountInitial, accountName, canChangePassword, roleLabel, type Me } from '../users';

const keyIcon = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="8" cy="15" r="4" />
    <path d="M11 12l9-9M17 6l3 3M14 9l2 2" />
  </svg>
);

/** The account button in the nav: shows who is signed in, and offers Change password and Sign out. */
export default function AccountMenu({
  who,
  onChangePassword,
  onLogout,
  initialOpen = false,
}: {
  who: Me | null;
  onChangePassword: () => void;
  onLogout: () => void;
  /** For tests. */
  initialOpen?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
  const wrap = useRef<HTMLDivElement | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const initial = accountInitial(who);
  const name = accountName(who);

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) button.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(true);
    };
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  // Arrow keys move between the items. Tab leaves the menu and closes it.
  function onMenuKey(e: React.KeyboardEvent) {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      items[(at + step + items.length) % items.length]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div className="account" ref={wrap}>
      <button
        type="button"
        ref={button}
        className="account-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="account-menu"
        aria-label={who ? `Account: ${name}, ${roleLabel(who.role)}` : 'Account'}
        onClick={() => setOpen((o) => !o)}
      >
        {initial ? <span aria-hidden>{initial}</span> : keyIcon}
      </button>
      {open && (
        <div className="account-pop" id="account-menu" role="menu" aria-label="Account" onKeyDown={onMenuKey}>
          <div className="account-who" role="presentation">
            <strong>{name}</strong>
            <span>{who ? (who.via === 'user' ? roleLabel(who.role) : 'Signed in with an API key') : ''}</span>
          </div>
          {canChangePassword(who) && (
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onChangePassword(); }}>
              Change password
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onLogout(); }}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
