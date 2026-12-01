import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { useAuth, useUi } from '../../context/hooks';
import { formatDateTime, roleLabel } from '../../lib/format';

const MODES = [
  { value: 'open', label: 'Open', hint: 'Anyone with the link can create an account and start straight away.' },
  { value: 'approval', label: 'Approval needed', hint: 'Anyone can sign up, but you approve each account before it works.' },
  { value: 'closed', label: 'Closed', hint: 'Only administrators can create accounts.' },
];

/** Administrator tools: who can sign up, and managing accounts. */
export default function AdminCard({ onChange }) {
  const { user: me } = useAuth();
  const ui = useUi();
  const [users, setUsers] = useState(null);
  const [mode, setMode] = useState('');
  const [form, setForm] = useState({ name: '', email: '', role: 'user' });
  const [secret, setSecret] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api('/api/admin/users'), api('/api/admin/settings')])
      .then(([list, settings]) => {
        if (cancelled) return;
        setUsers(list.users);
        setMode(settings.registrationMode);
      })
      .catch(() => { if (!cancelled) setUsers([]); });
    return () => { cancelled = true; };
  }, []);

  const replace = (updated) =>
    setUsers((current) => current.map((item) => (item.id === updated.id ? updated : item)));

  /** Runs an admin request and reports the outcome. */
  const run = async (task) => {
    setBusy(true);
    try {
      await task();
      onChange?.();
    } catch (error) {
      ui.notify(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const changeMode = (value) =>
    run(async () => {
      const result = await api('/api/admin/settings', {
        method: 'PATCH',
        body: { registrationMode: value },
      });
      setMode(result.registrationMode);
      ui.notify(result.message, 'success');
    });

  const patch = (target, changes, message) =>
    run(async () => {
      const result = await api(`/api/admin/users/${target.id}`, { method: 'PATCH', body: changes });
      replace(result.user);
      ui.notify(message, 'success');
    });

  const create = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await api('/api/admin/users', { method: 'POST', body: form });
      setUsers((current) => [...current, result.user]);
      setForm({ name: '', email: '', role: 'user' });
      setSecret({
        title: `Temporary password for ${result.user.email}`,
        value: result.temporaryPassword,
        note: 'Pass it on securely. It is shown only once, and they will be asked to change it.',
      });
    });
  };

  const resetLink = (target) =>
    run(async () => {
      const result = await api(`/api/admin/users/${target.id}/reset-link`, { method: 'POST', body: {} });
      setSecret({
        title: `Password reset link for ${target.email}`,
        value: result.url,
        note: 'Send it to them. It works once and expires in one hour.',
      });
    });

  const remove = async (target) => {
    const confirmed = await ui.confirm({
      title: `Delete ${target.email || target.legacyUsername}?`,
      message: 'The account and its whole workspace — folders, posts, drafts and saved tokens — are permanently deleted.',
      confirmLabel: 'Delete account',
      danger: true,
    });
    if (!confirmed) return;

    run(async () => {
      const result = await api(`/api/admin/users/${target.id}`, { method: 'DELETE' });
      setUsers((current) => current.filter((item) => item.id !== target.id));
      ui.notify(result.message, 'success');
    });
  };

  const copySecret = async () => {
    try {
      await navigator.clipboard.writeText(secret.value);
      ui.notify('Copied.', 'success');
    } catch {
      ui.notify('Select the text and copy it manually.', 'error');
    }
  };

  const pending = (users || []).filter((item) => item.pendingApproval);

  return (
    <div className="panel">
      <h3 className="panel-title">People and access</h3>
      <p className="panel-subtitle">
        Administrators run this installation. Managers assign and follow up
        tasks. Members do the content work. Everyone has a private workspace.
      </p>

      <fieldset className="choice-grid three" disabled={busy || !mode}>
        <legend>Who can create an account?</legend>
        {MODES.map((option) => (
          <label className={`choice ${mode === option.value ? 'selected' : ''}`} key={option.value}>
            <span className="check-control">
              <input
                type="radio"
                name="registration-mode"
                checked={mode === option.value}
                onChange={() => changeMode(option.value)}
              />
              <strong>{option.label}</strong>
            </span>
            <small>{option.hint}</small>
          </label>
        ))}
      </fieldset>

      {pending.length > 0 && (
        <div className="notice notice-info">
          <span>
            {pending.length === 1
              ? `${pending[0].email} is waiting for approval.`
              : `${pending.length} accounts are waiting for approval.`}
          </span>
        </div>
      )}

      {secret && (
        <div className="secret-box" role="status">
          <strong>{secret.title}</strong>
          <code>{secret.value}</code>
          <small>{secret.note}</small>
          <div className="queue-actions">
            <button className="button button-primary" type="button" onClick={copySecret}>Copy</button>
            <button className="button button-secondary" type="button" onClick={() => setSecret(null)}>Done</button>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Person</th>
              <th>Role</th>
              <th>Status</th>
              <th>Last sign-in</th>
              <th><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {users === null && (
              <tr><td colSpan={5}>Loading accounts…</td></tr>
            )}
            {(users || []).map((item) => {
              const isMe = item.id === me.id;
              return (
                <tr key={item.id}>
                  <td>
                    <strong>{item.name}{isMe && ' (you)'}</strong>
                    <small>{item.email || `No email yet — username “${item.legacyUsername}”`}</small>
                  </td>
                  <td>
                    <select
                      className="select"
                      value={item.role}
                      disabled={busy || isMe}
                      aria-label={`Role for ${item.name}`}
                      onChange={(event) =>
                        patch(item, { role: event.target.value }, `${item.name} is now: ${roleLabel(event.target.value)}.`)
                      }
                    >
                      <option value="user">Member</option>
                      <option value="manager">Manager</option>
                      <option value="admin">Administrator</option>
                    </select>
                  </td>
                  <td>
                    <span className={`status-pill ${item.active ? 'status-approved' : item.pendingApproval ? 'status-queued' : 'status-off'}`}>
                      {item.active ? 'Active' : item.pendingApproval ? 'Awaiting approval' : 'Deactivated'}
                    </span>
                  </td>
                  <td>{formatDateTime(item.lastLoginAt)}</td>
                  <td>
                    <div className="queue-actions">
                      {!item.active && (
                        <button
                          className="button button-primary"
                          type="button"
                          disabled={busy}
                          onClick={() => patch(item, { active: true }, `${item.name} can now sign in.`)}
                        >
                          {item.pendingApproval ? 'Approve' : 'Reactivate'}
                        </button>
                      )}
                      {item.active && !isMe && (
                        <button
                          className="button button-secondary"
                          type="button"
                          disabled={busy}
                          onClick={() => patch(item, { active: false }, `${item.name} was deactivated and signed out.`)}
                        >
                          Deactivate
                        </button>
                      )}
                      {item.email && !isMe && (
                        <button className="button button-secondary" type="button" disabled={busy} onClick={() => resetLink(item)}>
                          Reset link
                        </button>
                      )}
                      {!isMe && (
                        <button className="button button-danger-outline" type="button" disabled={busy} onClick={() => remove(item)}>
                          Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <form className="settings-subsection" onSubmit={create}>
        <h4>Add a person</h4>
        <p className="panel-subtitle">
          Creates the account with a temporary password for you to pass on.
        </p>
        <div className="inline-form">
          <label className="field">
            <span>Name</span>
            <input
              value={form.name}
              maxLength={80}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              placeholder="Full name"
            />
          </label>
          <label className="field">
            <span>Email address</span>
            <input
              type="email"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              placeholder="name@example.com"
              required
            />
          </label>
          <label className="field narrow">
            <span>Role</span>
            <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
              <option value="user">Member</option>
              <option value="manager">Manager</option>
              <option value="admin">Administrator</option>
            </select>
          </label>
          <button className="button button-primary" type="submit" disabled={busy || !form.email.trim()}>
            Create account
          </button>
        </div>
      </form>
    </div>
  );
}
