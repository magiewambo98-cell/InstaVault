import { useEffect, useState } from 'react';
import { api, hasToken } from '../api/client';
import { PasswordField } from '../components/common';
import { useAuth } from '../context/hooks';
import { navigate } from '../lib/router';

const VIEWS = ['login', 'register', 'forgot', 'reset', 'upgrade'];

const COPY = {
  login: ['Welcome back', 'Sign in with your email address to open your workspace.'],
  register: ['Create your account', 'Each account gets its own private InstaVault workspace.'],
  forgot: ['Reset your password', 'Enter your email address and we will help you choose a new password.'],
  reset: ['Choose a new password', 'This link works once and expires an hour after it was created.'],
  upgrade: ['Add your email address', 'Accounts created before email sign-in used a username. Confirm it once and add the email you will sign in with from now on.'],
};

export default function AuthPage({ route, backendOnline }) {
  const auth = useAuth();
  const [server, setServer] = useState(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [remember, setRemember] = useState(true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  // Ask the server whether sign-ups are open and whether anyone exists yet.
  useEffect(() => {
    if (!backendOnline) return undefined;
    let cancelled = false;
    api('/api/auth/config', { anonymous: true })
      .then((result) => { if (!cancelled) setServer(result); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [backendOnline]);

  // No administrator yet: the server owner has to finish the set-up.
  const needsSetup = server?.needsSetup === true;
  const view = VIEWS.includes(route.page) ? route.page : 'login';
  const signUpsClosed = server?.registrationMode === 'closed' || needsSetup;
  const [title, subtitle] = COPY[view];

  const go = (to) => {
    setError('');
    setDone('');
    setPassword('');
    setRepeat('');
    auth.clearNotice();
    navigate(to);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setDone('');

    if ((view === 'register' || view === 'reset') && password !== repeat) {
      setError('The two passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      if (view === 'login') {
        await auth.signIn({ email, password, remember });
      } else if (view === 'register') {
        const result = await auth.register({ name, email, password, remember });
        if (result.pending) {
          setDone(result.message);
          setPassword('');
          setRepeat('');
        }
      } else if (view === 'upgrade') {
        await auth.upgradeLegacy({ username, password, email });
      } else if (view === 'forgot') {
        const result = await api('/api/auth/forgot-password', {
          method: 'POST',
          body: { email },
          anonymous: true,
        });
        setDone(result.message);
      } else if (view === 'reset') {
        const result = await api('/api/auth/reset-password', {
          method: 'POST',
          body: { token: route.query.token, password },
          anonymous: true,
        });
        setPassword('');
        setRepeat('');
        navigate('login', { replace: true });
        setDone(result.message);
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  const submitLabel = {
    login: 'Sign in',
    register: 'Create account',
    forgot: 'Send reset instructions',
    reset: 'Save new password',
    upgrade: 'Add email and sign in',
  }[view];

  const emailField = (label = 'Email address') => (
    <label className="field">
      <span>{label}</span>
      <input
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder="you@example.com"
        autoComplete="email"
        autoFocus={view !== 'upgrade'}
        required
      />
    </label>
  );

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand auth-brand">
          <div className="brand-mark">IV</div>
          <div>
            <strong>InstaVault</strong>
            <span>CONTENT WORKSPACE</span>
          </div>
        </div>

        <h1>{title}</h1>
        <p className="auth-subtitle">{subtitle}</p>

        {!backendOnline && (
          <div className="notice notice-error" role="alert">
            <span>
              Cannot reach the InstaVault server. If it was asleep it can
              take up to a minute to wake — this page will reconnect by itself.
            </span>
          </div>
        )}

        {auth.notice && (
          <div className="notice notice-info" role="status">
            <span>{auth.notice}</span>
            {hasToken() && (
              <button className="text-button" type="button" onClick={() => window.location.reload()}>
                Try again
              </button>
            )}
          </div>
        )}

        {done && <div className="notice notice-success" role="status"><span>{done}</span></div>}

        {needsSetup && (
          <div className="notice notice-info" role="status">
            <span>
              This installation has no administrator yet. Whoever runs the
              server sets <code>ADMIN_EMAIL</code> and{' '}
              <code>ADMIN_PASSWORD</code> (or runs{' '}
              <code>npm run create-admin</code>), then signs in here.
            </span>
          </div>
        )}

        {view === 'register' && signUpsClosed ? (
          <div className="notice notice-info">
            <span>
              {needsSetup
                ? 'Accounts can be created once the administrator has signed in.'
                : 'Sign-ups are closed. Ask an administrator to create an account for you.'}
            </span>
          </div>
        ) : (
          <>
            {view === 'register' && (
              <label className="field">
                <span>Your name</span>
                <input
                  value={name}
                  maxLength={80}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Full name"
                  autoComplete="name"
                  required
                />
              </label>
            )}

            {view === 'upgrade' && (
              <label className="field">
                <span>Your old username</span>
                <input
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoFocus
                  required
                />
              </label>
            )}

            {view !== 'reset' && emailField(view === 'upgrade' ? 'Email address to sign in with' : undefined)}

            {view !== 'forgot' && (
              <PasswordField
                label={view === 'reset' ? 'New password' : view === 'upgrade' ? 'Your current password' : 'Password'}
                value={password}
                onChange={setPassword}
                autoComplete={view === 'login' || view === 'upgrade' ? 'current-password' : 'new-password'}
                minLength={view === 'register' || view === 'reset' ? 8 : undefined}
                hint={view === 'register' || view === 'reset' ? 'At least 8 characters.' : undefined}
                required
              />
            )}

            {(view === 'register' || view === 'reset') && (
              <PasswordField
                label="Repeat password"
                value={repeat}
                onChange={setRepeat}
                autoComplete="new-password"
                minLength={8}
                required
              />
            )}

            {view === 'login' && (
              <div className="auth-row">
                <label className="check-control">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(event) => setRemember(event.target.checked)}
                  />
                  <span>Keep me signed in</span>
                </label>
                <button className="auth-link" type="button" onClick={() => go('forgot')}>
                  Forgot password?
                </button>
              </div>
            )}

            {view === 'register' && server?.registrationMode === 'approval' && (
              <p className="small-note">
                An administrator approves new accounts before they can sign in.
              </p>
            )}

            {view === 'forgot' && server && !server.emailDelivery && (
              <p className="small-note">
                This server cannot send email. An administrator can create a
                reset link for you from Settings.
              </p>
            )}

            {error && <p className="form-error" role="alert">{error}</p>}

            <button className="button button-primary auth-submit" type="submit" disabled={busy || !backendOnline}>
              {busy ? 'Please wait…' : submitLabel}
            </button>
          </>
        )}

        <div className="auth-footer">
          {view === 'login' && (
            <>
              {!signUpsClosed && (
                <p>New to InstaVault? <button className="auth-link" type="button" onClick={() => go('register')}>Create an account</button></p>
              )}
              <p>
                Used to sign in with a username?{' '}
                <button className="auth-link" type="button" onClick={() => go('upgrade')}>Add your email</button>
              </p>
            </>
          )}
          {view !== 'login' && (
            <p>
              <button className="auth-link" type="button" onClick={() => go('login')}>← Back to sign in</button>
            </p>
          )}
          <p className="auth-fine-print">Your workspace is private to your account.</p>
        </div>
      </form>
    </div>
  );
}
