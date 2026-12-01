import { useEffect, useState } from 'react';
import { API_BASE } from './api/client';
import Editor from './components/Editor';
import Shell from './components/Shell';
import AuthProvider from './context/AuthProvider';
import { useAuth } from './context/hooks';
import UiProvider from './context/UiProvider';
import WorkspaceProvider from './context/WorkspaceProvider';
import { DEFAULT_PAGE, pagesFor } from './lib/navigation';
import { navigate, useRoute } from './lib/router';
import Accounts from './pages/Accounts';
import Admin from './pages/Admin';
import AuthPage from './pages/AuthPage';
import Dashboard from './pages/Dashboard';
import Downloads from './pages/Downloads';
import Folders from './pages/Folders';
import Library from './pages/Library';
import Moderation from './pages/Moderation';
import Publishing from './pages/Publishing';
import Queue from './pages/Queue';
import Settings from './pages/Settings';
import Tasks from './pages/Tasks';

const PAGES = {
  dashboard: Dashboard,
  folders: Folders,
  library: Library,
  moderation: Moderation,
  queue: Queue,
  publishing: Publishing,
  accounts: Accounts,
  downloads: Downloads,
  settings: Settings,
  tasks: Tasks,
  admin: Admin,
};

/** Checks the server now, then every 30 s (every 5 s while it is down). */
function useBackendOnline() {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    let timer;
    let stopped = false;

    const check = async () => {
      const ok = await fetch(`${API_BASE}/api/health`)
        .then((response) => response.ok)
        .catch(() => false);
      if (stopped) return;
      setOnline(ok);
      timer = window.setTimeout(check, ok ? 30000 : 5000);
    };

    check();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, []);

  return online;
}

function Screens() {
  const { status, user } = useAuth();
  const route = useRoute();
  const backendOnline = useBackendOnline();

  // Pages this person's role may open (the server enforces it too).
  const known = pagesFor(user?.role).some((item) => item.id === route.page);
  const signedIn = status === 'signedIn';

  // Leave sign-in addresses once signed in, and unknown ones always.
  useEffect(() => {
    if (signedIn && !known) navigate(DEFAULT_PAGE, { replace: true });
  }, [signedIn, known]);

  if (status === 'checking') {
    return (
      <div className="auth-page">
        <div className="auth-card auth-checking">
          <div className="brand-mark">IV</div>
          <p>Opening your workspace…</p>
        </div>
      </div>
    );
  }

  if (!signedIn) {
    return <AuthPage route={route} backendOnline={backendOnline} />;
  }

  const page = known ? route.page : DEFAULT_PAGE;
  const Page = PAGES[page];

  return (
    // `key` gives each account a completely fresh workspace state.
    <WorkspaceProvider key={user.id}>
      <Shell page={page} backendOnline={backendOnline}>
        <Page backendOnline={backendOnline} />
      </Shell>
      <Editor />
    </WorkspaceProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <UiProvider>
        <Screens />
      </UiProvider>
    </AuthProvider>
  );
}
