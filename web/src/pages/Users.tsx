// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useState } from 'react';
import { createUser, deleteUser, listUsers, updateUser } from '../api';
import {
  errorText,
  isAdmin,
  NAME_RULES,
  passwordProblem,
  PASSWORD_RULES,
  roleLabel,
  ROLES,
  selfBlockReason,
  validateNewUser,
  whenText,
  type Me,
  type Role,
  type UserRecord,
} from '../users';

/** A password box with a show and hide button. The text never leaves the page except in the request. */
export function PasswordField({ id, label, value, onChange, problem, autoComplete = 'new-password' }: { id: string; label: string; value: string; onChange: (v: string) => void; problem?: string; autoComplete?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="dialog-field">
      <label htmlFor={id}>{label}</label>
      <div className="pw-row">
        <input id={id} type={shown ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} spellCheck={false} aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-err` : undefined} />
        <button type="button" className="pw-toggle" aria-pressed={shown} onClick={() => setShown((s) => !s)}>
          {shown ? 'Hide' : 'Show'}
          <span className="sr-only"> password</span>
        </button>
      </div>
      {problem && (
        <p id={`${id}-err`} className="field-error">
          {problem}
        </p>
      )}
    </div>
  );
}

export type RowAction = { name: string; kind: 'reset' | 'remove' } | null;

/** The table of accounts, with the controls on each row. Pure of network: the page passes the handlers. */
export function UsersTable({
  users,
  who,
  action,
  busy = false,
  onRole,
  onAction,
  onReset,
  onRemove,
}: {
  users: UserRecord[];
  who: Me | null;
  action: RowAction;
  busy?: boolean;
  onRole: (name: string, role: Role) => void;
  onAction: (a: RowAction) => void;
  onReset: (name: string, password: string) => void;
  onRemove: (name: string) => void;
}) {
  if (users.length === 0) return <p className="empty-state">No accounts yet. Create the first admin with shukractl user add, or add one here.</p>;
  return (
    <div className="investigation-table">
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Role</th>
            <th>Created</th>
            <th>Created by</th>
            <th>Last sign-in</th>
            <th>Manage</th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => {
            const roleBlock = selfBlockReason(u.name, who, 'role');
            const removeBlock = selfBlockReason(u.name, who, 'remove');
            const resetBlock = selfBlockReason(u.name, who, 'reset');
            const open = action?.name === u.name ? action.kind : null;
            return (
              <UserRow key={u.name} u={u} roleBlock={roleBlock} removeBlock={removeBlock} resetBlock={resetBlock} open={open} busy={busy} onRole={onRole} onAction={onAction} onReset={onReset} onRemove={onRemove} />
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function UserRow({ u, roleBlock, removeBlock, resetBlock, open, busy, onRole, onAction, onReset, onRemove }: { u: UserRecord; roleBlock: string; removeBlock: string; resetBlock: string; open: 'reset' | 'remove' | null; busy: boolean; onRole: (n: string, r: Role) => void; onAction: (a: RowAction) => void; onReset: (n: string, p: string) => void; onRemove: (n: string) => void }) {
  const note = [roleBlock, resetBlock, removeBlock].filter(Boolean).join(' ');
  return (
    <>
      <tr>
        <td>
          <strong>{u.name}</strong>
        </td>
        <td>
          <span className={`chip ${u.role === 'admin' ? 'is-ok' : 'is-info'}`}>{roleLabel(u.role)}</span>
        </td>
        <td>{whenText(u.createdAt)}</td>
        <td>{u.createdBy || 'unknown'}</td>
        <td>{whenText(u.lastLoginAt)}</td>
        <td>
          <div className="user-actions">
            <select aria-label={`Role of ${u.name}`} value={u.role} disabled={busy || roleBlock !== ''} aria-describedby={roleBlock ? `why-${u.name}` : undefined} onChange={(e) => onRole(u.name, e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r)}
                </option>
              ))}
            </select>
            <button type="button" aria-label={`Reset password of ${u.name}`} aria-expanded={open === 'reset'} disabled={busy || resetBlock !== ''} aria-describedby={resetBlock ? `why-${u.name}` : undefined} onClick={() => onAction(open === 'reset' ? null : { name: u.name, kind: 'reset' })}>
              Reset password
            </button>
            <button type="button" aria-label={`Remove ${u.name}`} aria-expanded={open === 'remove'} disabled={busy || removeBlock !== ''} aria-describedby={removeBlock ? `why-${u.name}` : undefined} onClick={() => onAction(open === 'remove' ? null : { name: u.name, kind: 'remove' })}>
              Remove
            </button>
          </div>
          {note && (
            <p id={`why-${u.name}`} className="hint">
              {note}
            </p>
          )}
        </td>
      </tr>
      {open === 'reset' && (
        <tr className="user-panel">
          <td colSpan={6}>
            <ResetForm name={u.name} busy={busy} onCancel={() => onAction(null)} onSave={(p) => onReset(u.name, p)} />
          </td>
        </tr>
      )}
      {open === 'remove' && (
        <tr className="user-panel">
          <td colSpan={6}>
            <div className="user-confirm" role="group" aria-label={`Confirm removing ${u.name}`}>
              <p>
                Remove <strong>{u.name}</strong>? Their sessions end now and they can no longer sign in.
              </p>
              <button type="button" className="primary" disabled={busy} onClick={() => onRemove(u.name)}>
                Remove {u.name}
              </button>
              <button type="button" onClick={() => onAction(null)}>
                Keep
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function ResetForm({ name, busy, onSave, onCancel }: { name: string; busy: boolean; onSave: (p: string) => void; onCancel: () => void }) {
  const [pw, setPw] = useState('');
  const [tried, setTried] = useState(false);
  const problem = passwordProblem(pw);
  return (
    <form
      className="user-confirm"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!problem && !busy) onSave(pw);
      }}
      noValidate
    >
      <PasswordField id={`reset-${name}`} label={`New password for ${name}`} value={pw} onChange={setPw} problem={tried ? problem : undefined} />
      <button type="submit" className="primary" disabled={busy}>
        Set password
      </button>
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}

function AddUser({ busy, onAdd }: { busy: boolean; onAdd: (name: string, password: string, role: Role) => Promise<boolean> }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('readonly');
  const [tried, setTried] = useState(false);
  const problems = validateNewUser({ name, password, role });
  return (
    <form
      className="user-add"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        setTried(true);
        if (Object.keys(problems).length > 0 || busy) return;
        if (await onAdd(name, password, role)) {
          setName('');
          setPassword('');
          setTried(false);
        }
      }}
    >
      <div className="dialog-field">
        <label htmlFor="add-name">Name</label>
        <input id="add-name" type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-invalid={tried && problems.name ? true : undefined} aria-describedby={tried && problems.name ? 'add-name-err' : undefined} />
        {tried && problems.name && (
          <p id="add-name-err" className="field-error">
            {problems.name}
          </p>
        )}
      </div>
      <PasswordField id="add-password" label="Password" value={password} onChange={setPassword} problem={tried ? problems.password : undefined} />
      <div className="dialog-field">
        <label htmlFor="add-role">Role</label>
        <select id="add-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {roleLabel(r)}
            </option>
          ))}
        </select>
      </div>
      <button type="submit" className="primary" disabled={busy}>
        Add user
      </button>
    </form>
  );
}

export default function Users({ who }: { who: Me | null }) {
  const [users, setUsers] = useState<UserRecord[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [action, setAction] = useState<RowAction>(null);
  const [busy, setBusy] = useState(false);
  const admin = isAdmin(who);

  const load = useCallback(async () => {
    try {
      setUsers((await listUsers()).users);
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => {
    if (admin) void load();
  }, [admin, load]);

  /** Runs one change, shows the daemon's words if it fails, and reloads the list if it works. */
  async function run(done: string, fn: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await fn();
      setNotice(done);
      setAction(null);
      await load();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!admin) {
    return (
      <section className="card">
        <p className="eyebrow">USERS</p>
        <h3>Admins only</h3>
        <p>Managing accounts needs an admin. Ask one to add you or to change your role.</p>
      </section>
    );
  }

  return (
    <div className="grid">
      <section className="card span3">
        <p className="eyebrow">ACCOUNTS</p>
        <h3>{users === null ? 'Accounts' : `${users.length} account${users.length === 1 ? '' : 's'}`}</h3>
        <p className="hint">Admins can do everything. Read-only accounts can look but not change anything. Sessions last up to 12 hours and end after 2 hours idle.</p>
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
        <p className="sr-only" role="status">
          {notice}
        </p>
        {notice && <p className="user-notice">{notice}</p>}
        {users && <UsersTable users={users} who={who} action={action} busy={busy} onRole={(n, r) => void run(`${n} is now ${roleLabel(r).toLowerCase()}.`, () => updateUser(n, { role: r }))} onAction={setAction} onReset={(n, p) => void run(`The password of ${n} was reset.`, () => updateUser(n, { password: p }))} onRemove={(n) => void run(`${n} was removed.`, () => deleteUser(n))} />}
      </section>

      <section className="card span3">
        <p className="eyebrow">NEW ACCOUNT</p>
        <h3>Add user</h3>
        <p className="hint">
          {NAME_RULES} {PASSWORD_RULES}
        </p>
        <AddUser busy={busy} onAdd={(n, p, r) => run(`${n} was added.`, () => createUser(n, p, r))} />
      </section>
    </div>
  );
}
