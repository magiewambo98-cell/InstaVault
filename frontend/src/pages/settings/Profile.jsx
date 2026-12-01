import { useState } from 'react';
import { PasswordField } from '../../components/common';
import { useAuth, useUi } from '../../context/hooks';
import { roleLabel } from '../../lib/format';

export function ProfileCard() {
  const { user, updateProfile } = useAuth();
  const ui = useUi();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const emailChanged = email.trim().toLowerCase() !== (user.email || '');
  const changed = emailChanged || name.trim() !== user.name;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await updateProfile({
        name,
        ...(emailChanged ? { email, currentPassword } : {}),
      });
      setCurrentPassword('');
      ui.notify('Profile updated.', 'success');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="panel" onSubmit={submit}>
      <h3 className="panel-title">Your profile</h3>
      <p className="panel-subtitle">
        {roleLabel(user.role)} · You sign in with your email address.
      </p>

      <div className="form-grid">
        <label className="field">
          <span>Name</span>
          <input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} required />
        </label>

        <label className="field">
          <span>Email address</span>
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />
        </label>

        {emailChanged && (
          <PasswordField
            label="Current password (needed to change your email)"
            value={currentPassword}
            onChange={setCurrentPassword}
            autoComplete="current-password"
            required
          />
        )}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      <button className="button button-primary" type="submit" disabled={busy || !changed}>
        {busy ? 'Saving…' : 'Save profile'}
      </button>
    </form>
  );
}

export function PasswordCard() {
  const { user, changePassword } = useAuth();
  const ui = useUi();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (next !== repeat) return setError('The two new passwords do not match.');

    setBusy(true);
    setError('');
    try {
      const result = await changePassword(current, next);
      setCurrent('');
      setNext('');
      setRepeat('');
      ui.notify(result.message, 'success');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
    return undefined;
  };

  return (
    <form className="panel" onSubmit={submit}>
      <h3 className="panel-title">Password</h3>
      <p className="panel-subtitle">
        {user.mustChangePassword
          ? 'You are using a temporary password from an administrator. Choose your own now.'
          : 'Changing your password signs you out on every other device.'}
      </p>

      <div className="form-grid">
        <PasswordField
          label={user.mustChangePassword ? 'Temporary password' : 'Current password'}
          value={current}
          onChange={setCurrent}
          autoComplete="current-password"
          required
        />
        <PasswordField
          label="New password"
          value={next}
          onChange={setNext}
          autoComplete="new-password"
          minLength={8}
          hint="At least 8 characters. A short sentence works well."
          required
        />
        <PasswordField
          label="Repeat new password"
          value={repeat}
          onChange={setRepeat}
          autoComplete="new-password"
          minLength={8}
          required
        />
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      <button className="button button-primary" type="submit" disabled={busy || !current || !next}>
        {busy ? 'Updating…' : 'Change password'}
      </button>
    </form>
  );
}
