import { useAuth, useUi, useWorkspace } from '../context/hooks';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { initials, roleLabel } from '../lib/format';
import { navigate } from '../lib/router';
import { pagesFor } from '../lib/navigation';

const SAVE_LABELS = {
  saved: 'All changes saved',
  pending: 'Unsaved changes…',
  saving: 'Saving…',
  error: 'Save failed — retrying',
};

/** Open tasks assigned to me; rechecked whenever the page changes. */
function useOpenTaskCount(userId, page) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api('/api/tasks')
      .then((result) => {
        if (cancelled) return;
        setCount(result.tasks.filter(
          (task) => task.assigneeId === userId && task.status !== 'done'
        ).length);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [userId, page]);

  return count;
}

/** Sidebar, top bar and the frame around every signed-in page. */
export default function Shell({ page, backendOnline, children }) {
  const { user, signOut } = useAuth();
  const workspace = useWorkspace();
  const { confirm } = useUi();

  const navItems = pagesFor(user.role);
  const current = navItems.find((item) => item.id === page) || navItems[0];
  const counts = {
    tasks: useOpenTaskCount(user.id, page),
    moderation: workspace.review.length,
    queue: workspace.queue.length,
    publishing: workspace.approved.length,
  };

  const handleSignOut = async () => {
    const saved = await workspace.flush();

    if (!saved) {
      const leave = await confirm({
        title: 'Sign out without saving?',
        message: 'Your latest changes could not be saved to the server and will be lost.',
        confirmLabel: 'Sign out anyway',
        danger: true,
      });
      if (!leave) return;
    }
    // The next person to sign in starts on their own Dashboard.
    navigate('login', { replace: true });
    signOut();
  };

  const saveLabel =
    workspace.status === 'ready' ? SAVE_LABELS[workspace.saveState] : 'Loading workspace…';

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">IV</div>
          <div>
            <strong>InstaVault</strong>
            <span>CONTENT WORKSPACE</span>
          </div>
        </div>

        <div className="workspace-label">WORKSPACE</div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          {navItems.map((item) => (
            <button
              className={`nav-item ${page === item.id ? 'active' : ''}`}
              key={item.id}
              type="button"
              aria-current={page === item.id ? 'page' : undefined}
              onClick={() => navigate(item.id)}
            >
              <span className="nav-icon" aria-hidden="true">{item.icon}</span>
              {item.label}
              {counts[item.id] > 0 && (
                <span className="nav-count">{counts[item.id]}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className={`connection-dot ${backendOnline ? 'online' : ''}`} />
          <div>
            <strong>{backendOnline ? 'Server connected' : 'Server unreachable'}</strong>
            <small>{saveLabel}</small>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-title">
            <span className="eyebrow">INSTAVAULT WORKSPACE</span>
            <h1>{current.label}</h1>
          </div>

          <div className="topbar-right">
            <span
              className={`connection-badge save-${workspace.saveState} ${backendOnline ? 'connected' : ''}`}
              role="status"
            >
              <i />
              {backendOnline ? saveLabel : 'Server unreachable'}
            </span>

            <button
              className="user-chip"
              type="button"
              onClick={() => navigate('settings')}
              title="Account settings"
            >
              <span className="avatar">{initials(user.name)}</span>
              <span className="user-chip-text">
                <strong>{user.name}</strong>
                <small>{roleLabel(user.role)}</small>
              </span>
            </button>

            <button
              className="button button-secondary"
              type="button"
              onClick={handleSignOut}
            >
              Sign out
            </button>
          </div>
        </header>

        <div className="page-content">
          {user.mustChangePassword && page !== 'settings' && (
            <div className="notice notice-info">
              <span>You are using a temporary password. Choose your own to keep your account secure.</span>
              <button className="text-button" type="button" onClick={() => navigate('settings')}>
                Change password
              </button>
            </div>
          )}

          {workspace.status === 'loading' && (
            <div className="notice notice-info">Loading your workspace…</div>
          )}

          {workspace.status === 'error' && (
            <div className="notice notice-error" role="alert">
              <span>
                Your workspace could not be loaded, so editing is paused to protect your saved content.
              </span>
              <button className="text-button" type="button" onClick={workspace.reload}>
                Try again
              </button>
            </div>
          )}

          {children}

          <footer className="app-footer">
            <span>InstaVault</span>
            <span>Instagram content workspace · Version {__APP_VERSION__}</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
