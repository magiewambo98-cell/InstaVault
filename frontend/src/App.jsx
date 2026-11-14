
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import Cropper from 'react-easy-crop';
import './App.css';

const API_BASE = (
  import.meta.env.VITE_API_URL || 'http://localhost:5000'
).replace(/\/$/, '');

const makeId = (prefix = 'item') =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const getCropImageSource = (source) => {
  if (!source) return '';
  if (source.startsWith('data:') || source.startsWith('blob:')) return source;
  return `${API_BASE}/api/image?url=${encodeURIComponent(source)}`;
};

const getCroppedImg = (imageSrc, pixelCrop) =>
  new Promise((resolve, reject) => {
    const image = new Image();

    if (!imageSrc.startsWith('data:') && !imageSrc.startsWith('blob:')) {
      image.crossOrigin = 'anonymous';
    }

    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');

        if (!context) {
          reject(new Error('Could not create the crop editor.'));
          return;
        }

        canvas.width = Math.round(pixelCrop.width);
        canvas.height = Math.round(pixelCrop.height);

        context.drawImage(
          image,
          pixelCrop.x,
          pixelCrop.y,
          pixelCrop.width,
          pixelCrop.height,
          0,
          0,
          canvas.width,
          canvas.height
        );

        resolve(canvas.toDataURL('image/jpeg', 0.95));
      } catch (error) {
        reject(new Error(`Could not crop image: ${error.message}`));
      }
    };

    image.onerror = () =>
      reject(new Error('Could not load the image for cropping.'));

    image.src = imageSrc;
  });

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: '▦' },
  { id: 'folders', label: 'Folders', icon: '▰' },
  { id: 'library', label: 'Content Library', icon: '▣' },
  { id: 'moderation', label: 'Moderation', icon: '◉' },
  { id: 'queue', label: 'Approval Queue', icon: '◷' },
  { id: 'accounts', label: 'Instagram Accounts', icon: '◎' },
  { id: 'publishing', label: 'Publishing', icon: '↗' },
  { id: 'downloads', label: 'Downloads', icon: '↓' },
  { id: 'settings', label: 'Settings', icon: '⚙' },
];

function App() {
  const [activePage, setActivePage] = useState('dashboard');

  // Multi-user authentication. The session token is kept only in this browser.
  const [authToken, setAuthToken] = useState(() =>
    window.sessionStorage.getItem('instavault_session') || ''
  );
  const [authUser, setAuthUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [authUsername, setAuthUsername] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  // Apify account management
  const [apifyStatus, setApifyStatus] = useState(null);
  const [apifyLoading, setApifyLoading] = useState(false);
  const [apifyMessage, setApifyMessage] = useState('');
  const [apifyMessageType, setApifyMessageType] = useState('info');
  const [sharedApifyToken, setSharedApifyToken] = useState('');
  const [individualApifyToken, setIndividualApifyToken] = useState('');
  const [apifyUsers, setApifyUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);

  const authHeaders = useCallback(
    (extra = {}) => ({
      ...extra,
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    }),
    [authToken]
  );

  const apifyRequest = useCallback(async (endpoint, options = {}) => {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers: authHeaders({
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.success === false) {
      throw new Error(data.message || 'The request could not be completed.');
    }
    return data;
  }, [authHeaders]);

  const loadApifySettings = useCallback(async () => {
    if (!authToken) return;
    setApifyLoading(true);
    setApifyMessage('');
    try {
      const status = await apifyRequest('/api/apify/status');
      setApifyStatus(status);
      if (authUser?.role === 'admin') {
        setUsersLoading(true);
        try {
          const result = await apifyRequest('/api/admin/users');
          setApifyUsers(Array.isArray(result.users) ? result.users : []);
        } finally {
          setUsersLoading(false);
        }
      }
    } catch (error) {
      setApifyMessage(error.message || 'Could not load Apify settings.');
      setApifyMessageType('error');
    } finally {
      setApifyLoading(false);
    }
  }, [authToken, authUser, apifyRequest]);

  useEffect(() => {
    if (activePage === 'settings' && authToken && authUser) {
      loadApifySettings();
    }
  }, [activePage, authToken, authUser, loadApifySettings]);

  const saveSharedApifyToken = async () => {
    if (!sharedApifyToken.trim()) {
      setApifyMessage('Enter the shared Apify token first.');
      setApifyMessageType('error');
      return;
    }
    setApifyLoading(true);
    try {
      const result = await apifyRequest('/api/admin/shared-apify-token', {
        method: 'POST', body: JSON.stringify({ token: sharedApifyToken.trim() }),
      });
      setSharedApifyToken('');
      setApifyMessage(`${result.message} Account: ${result.username}`);
      setApifyMessageType('success');
      await loadApifySettings();
    } catch (error) {
      setApifyMessage(error.message);
      setApifyMessageType('error');
    } finally {
      setApifyLoading(false);
    }
  };

  const saveIndividualApifyToken = async () => {
    if (!individualApifyToken.trim()) {
      setApifyMessage('Enter your individual Apify token first.');
      setApifyMessageType('error');
      return;
    }
    setApifyLoading(true);
    try {
      const result = await apifyRequest('/api/apify/individual-token', {
        method: 'POST', body: JSON.stringify({ token: individualApifyToken.trim() }),
      });
      setIndividualApifyToken('');
      setApifyMessage(`${result.message} Account: ${result.username}`);
      setApifyMessageType('success');
      await loadApifySettings();
    } catch (error) {
      setApifyMessage(error.message);
      setApifyMessageType('error');
    } finally {
      setApifyLoading(false);
    }
  };

  const changeApifyMode = async (mode) => {
    setApifyLoading(true);
    try {
      const result = await apifyRequest('/api/apify/mode', {
        method: 'POST', body: JSON.stringify({ mode }),
      });
      setApifyMessage(result.message);
      setApifyMessageType('success');
      await loadApifySettings();
    } catch (error) {
      setApifyMessage(error.message);
      setApifyMessageType('error');
    } finally {
      setApifyLoading(false);
    }
  };

  const testSelectedApify = async () => {
    setApifyLoading(true);
    try {
      const result = await apifyRequest('/api/apify-test');
      setApifyMessage(`${result.message} Account: ${result.username}`);
      setApifyMessageType('success');
      await loadApifySettings();
    } catch (error) {
      setApifyMessage(error.message);
      setApifyMessageType('error');
    } finally {
      setApifyLoading(false);
    }
  };

  const setUserActive = async (userId, active) => {
    try {
      await apifyRequest(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PATCH', body: JSON.stringify({ active }),
      });
      setApifyUsers((current) => current.map((user) =>
        user.id === userId ? { ...user, active } : user
      ));
      setApifyMessage(active ? 'User account activated.' : 'User account deactivated.');
      setApifyMessageType('success');
    } catch (error) {
      setApifyMessage(error.message);
      setApifyMessageType('error');
    }
  };

  const handleAuthSubmit = async (event) => {
    event.preventDefault();
    setAuthError('');

    const cleanUsername = authUsername.trim();
    if (!cleanUsername || !authPassword) {
      setAuthError('Enter your username and password.');
      return;
    }

    setAuthBusy(true);
    try {
      const response = await fetch(
        `${API_BASE}/api/auth/${authMode === 'register' ? 'register' : 'login'}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: cleanUsername,
            password: authPassword,
          }),
        }
      );
      const data = await response.json();
      if (!response.ok || !data.success || !data.token || !data.user) {
        throw new Error(data.message || 'Authentication failed.');
      }

      window.sessionStorage.setItem('instavault_session', data.token);
      setWorkspaceLoaded(false);
      setSavingStatus('Loading');
      setAuthToken(data.token);
      setAuthUser(data.user);
      setAuthReady(true);
      setAuthPassword('');
      setAuthError('');
    } catch (error) {
      setAuthError(error.message || 'Could not connect to the InstaVault server.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = () => {
    window.sessionStorage.removeItem('instavault_session');
    setAuthToken('');
    setAuthUser(null);
    setAuthReady(true);
    setWorkspaceLoaded(false);
    setFolders([]);
    setPosts([]);
    setDrafts([]);
    setSourceAccounts([]);
    setDestinationAccounts([]);
    setQueue([]);
    setApprovedIds([]);
    setActivePage('dashboard');
    setSavingStatus('Signed out');
    setAuthPassword('');
    setAuthUsername('');
  };

  // Fetch form.
  const [username, setUsername] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [fetchFolderId, setFetchFolderId] = useState('');

  // Main workspace data.
  const [folders, setFolders] = useState([]);
  const [posts, setPosts] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [sourceAccounts, setSourceAccounts] = useState([]);
  const [destinationAccounts, setDestinationAccounts] = useState([]);
  const [queue, setQueue] = useState([]);
  const [approvedIds, setApprovedIds] = useState([]);

  // Folder creation and management.
  const [newFolderName, setNewFolderName] = useState('');
  const [selectedFolderFilter, setSelectedFolderFilter] = useState('all');

  // Workspace status.
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false);
  const [savingStatus, setSavingStatus] = useState('Loading');
  const [backendStatus, setBackendStatus] = useState('Checking');

  // Notifications and fetching.
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('info');

  // Editor.
  const [selectedPostId, setSelectedPostId] = useState(null);
  const [currentImage, setCurrentImage] = useState(0);
  const [captionDraft, setCaptionDraft] = useState('');
  const [downloading, setDownloading] = useState(false);

  // Search and accounts.
  const [searchTerm, setSearchTerm] = useState('');
  const [accountName, setAccountName] = useState('');
  const [selectedSourceFilter, setSelectedSourceFilter] = useState('all');

  // Bulk operations.
  const [selectedDeleteIds, setSelectedDeleteIds] = useState([]);
  const [bulkDestinationId, setBulkDestinationId] = useState('');
  const [olderThanDate, setOlderThanDate] = useState('');

  // Crop editor.
  const [cropOpen, setCropOpen] = useState(false);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [aspect, setAspect] = useState(1);
  const [originalAspect, setOriginalAspect] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);
  const [cropping, setCropping] = useState(false);

  const notify = (text, type = 'info') => {
    setMessage(text);
    setMessageType(type);
  };

  const selectedPost = drafts.find(
    (post) => post.id === selectedPostId
  ) || null;

  const getEffectiveDestination = useCallback(
    (post) => {
      if (!post) return '';

      if (
        post.destinationMode === 'individual' &&
        post.destinationAccountId
      ) {
        return post.destinationAccountId;
      }

      const folder = folders.find(
        (item) => item.id === post.folderId
      );

      return folder?.destinationAccountId || '';
    },
    [folders]
  );

  const getDestinationName = (destinationId) =>
    destinationAccounts.find(
      (account) => account.id === destinationId
    )?.username || 'Not assigned';

  const getFolderName = (folderId) =>
    folders.find((folder) => folder.id === folderId)?.name ||
    'Unassigned folder';

  const getFolderSourceIds = (folder) =>
    folder?.sourceAccountIds || [];

  // --------------------------------------------------
  // LOAD WORKSPACE AND MIGRATE OLDER DATA
  // --------------------------------------------------

  useEffect(() => {
    if (!authReady || !authToken || !authUser) return undefined;

    let cancelled = false;

    const loadWorkspace = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/workspace`, {
          headers: authHeaders(),
        });

        if (!response.ok) {
          throw new Error('Could not load saved workspace.');
        }

        const data = await response.json();
        const workspace = data.workspace || {};

        if (cancelled) return;

        const savedPosts = workspace.posts || [];
        const savedDrafts = workspace.drafts || [];
        const savedQueue = workspace.queue || [];
        const savedSources = workspace.sourceAccounts || [];
        const savedDestinations = workspace.destinationAccounts || [];

        let savedFolders = workspace.folders || [];

        const hasUnassignedContent = savedPosts.some(
          (post) => !post.folderId
        );

        let legacyFolderId = '';

        if (!savedFolders.length && savedPosts.length) {
          legacyFolderId = makeId('folder');

          savedFolders = [{
            id: legacyFolderId,
            name: 'Imported content',
            sourceAccountIds: [
              ...new Set(
                savedPosts
                  .map((post) => post.sourceAccountId)
                  .filter(Boolean)
              ),
            ],
            destinationAccountId: '',
            createdAt: new Date().toISOString(),
          }];
        } else if (hasUnassignedContent) {
          legacyFolderId = savedFolders[0]?.id || '';

          if (!legacyFolderId) {
            legacyFolderId = makeId('folder');

            savedFolders.push({
              id: legacyFolderId,
              name: 'Imported content',
              sourceAccountIds: [],
              destinationAccountId: '',
              createdAt: new Date().toISOString(),
            });
          }
        }

        const migratedPosts = savedPosts.map((post) => ({
          ...post,
          folderId: post.folderId || legacyFolderId || '',
          folderName:
            post.folderName ||
            savedFolders.find(
              (folder) =>
                folder.id === (post.folderId || legacyFolderId)
            )?.name ||
            'Imported content',
          destinationMode:
            post.destinationMode ||
            (post.destinationAccountId ? 'individual' : 'inherit'),
          images: [...(post.images || [])],
        }));

        const draftIdMap = new Map();

        const migratedDrafts = savedDrafts.map((draft) => {
          const original = migratedPosts.find(
            (post) =>
              post.id === draft.originalPostId ||
              post.id === draft.id
          );

          const independent =
            draft.originalPostId && draft.id !== draft.originalPostId;

          const newId = independent ? draft.id : makeId('draft');
          draftIdMap.set(draft.id, newId);

          return {
            ...draft,
            id: newId,
            originalPostId:
              draft.originalPostId || original?.id || draft.id,
            folderId:
              draft.folderId || original?.folderId || legacyFolderId || '',
            folderName:
              draft.folderName || original?.folderName || 'Imported content',
            sourceAccountId:
              draft.sourceAccountId || original?.sourceAccountId || '',
            sourceAccountUsername:
              draft.sourceAccountUsername ||
              original?.sourceAccountUsername ||
              original?.username ||
              draft.username ||
              '',
            destinationMode:
              draft.destinationMode ||
              (draft.destinationAccountId ? 'individual' : 'inherit'),
            images: [...(draft.images || [])],
            caption: draft.caption ?? original?.caption ?? '',
            status: draft.status || 'Review',
          };
        });

        const migratedQueue = [];

        savedQueue.forEach((item) => {
          const mappedId = draftIdMap.get(item.id) || item.id;

          let matchingDraft = migratedDrafts.find(
            (draft) => draft.id === mappedId
          );

          if (!matchingDraft) {
            matchingDraft = migratedDrafts.find(
              (draft) =>
                draft.originalPostId === item.originalPostId &&
                draft.sourceAccountId === item.sourceAccountId
            );
          }

          if (!matchingDraft) {
            matchingDraft = {
              ...item,
              id: makeId('draft'),
              originalPostId: item.originalPostId || item.id,
              folderId: item.folderId || legacyFolderId || '',
              folderName: item.folderName || 'Imported content',
              destinationMode:
                item.destinationMode ||
                (item.destinationAccountId ? 'individual' : 'inherit'),
              images: [...(item.images || [])],
              caption: item.caption || '',
              status: 'Queued',
            };

            migratedDrafts.push(matchingDraft);
          }

          if (
            !migratedQueue.some(
              (queued) => queued.id === matchingDraft.id
            )
          ) {
            migratedQueue.push({
              ...matchingDraft,
              status: 'Queued',
            });
          }
        });

        const folderSourceMap = new Map(
          savedFolders.map((folder) => [
            folder.id,
            new Set(folder.sourceAccountIds || []),
          ])
        );

        [...migratedPosts, ...migratedDrafts].forEach((post) => {
          if (!post.folderId || !post.sourceAccountId) return;

          if (!folderSourceMap.has(post.folderId)) {
            folderSourceMap.set(post.folderId, new Set());
          }

          folderSourceMap.get(post.folderId).add(post.sourceAccountId);
        });

        const finalFolders = savedFolders.map((folder) => ({
          ...folder,
          sourceAccountIds: [
            ...(folderSourceMap.get(folder.id) || new Set()),
          ],
        }));

        setFolders(finalFolders);
        setSourceAccounts(savedSources);
        setDestinationAccounts(savedDestinations);
        setPosts(migratedPosts);
        setDrafts(migratedDrafts);
        setQueue(migratedQueue);

        setApprovedIds(
          (workspace.approvedIds || []).map(
            (id) => draftIdMap.get(id) || id
          )
        );

        setFetchFolderId(finalFolders[0]?.id || '');
        setSavingStatus('Saved');
      } catch (error) {
        console.error('Workspace loading error:', error);

        if (!cancelled) {
          setSavingStatus('Unavailable');

          notify(
            'Could not load the saved workspace. Check your backend connection.',
            'error'
          );
        }
      } finally {
        if (!cancelled) setWorkspaceLoaded(true);
      }
    };

    loadWorkspace();

    return () => {
      cancelled = true;
    };
  }, [authReady, authToken, authUser, authHeaders]);

  // --------------------------------------------------
  // VERIFY EXISTING SESSION
  // --------------------------------------------------

  useEffect(() => {
    let cancelled = false;

    const verifySession = async () => {
      if (!authToken) {
        setAuthReady(true);
        return;
      }

      try {
        const response = await fetch(`${API_BASE}/api/auth/me`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        const data = await response.json();
        if (!response.ok || !data.success || !data.user) {
          throw new Error(data.message || 'Your session has expired.');
        }
        if (!cancelled) setAuthUser(data.user);
      } catch (error) {
        window.sessionStorage.removeItem('instavault_session');
        if (!cancelled) {
          setAuthToken('');
          setAuthUser(null);
          setAuthError('Your session has expired. Please sign in again.');
        }
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    };

    verifySession();
    return () => { cancelled = true; };
    // This check is intentionally performed once when the app starts.
    // Login updates authUser directly after receiving a valid token.
  }, []);

  // --------------------------------------------------
  // BACKEND CONNECTION
  // --------------------------------------------------

  useEffect(() => {
    fetch(`${API_BASE}/api/health`)
      .then((response) => {
        if (!response.ok) throw new Error('Backend unavailable');
        return response.json();
      })
      .then((data) => {
        setBackendStatus(
          data.status === 'OK' ? 'Connected' : 'Disconnected'
        );
      })
      .catch(() => setBackendStatus('Disconnected'));
  }, []);

  // --------------------------------------------------
  // AUTOMATIC WORKSPACE SAVING
  // --------------------------------------------------

  useEffect(() => {
    if (!authToken || !authUser || !workspaceLoaded) return;

    const workspace = {
      version: 4,
      folders,
      sourceAccounts,
      destinationAccounts,
      posts,
      drafts,
      queue,
      approvedIds,
    };

    setSavingStatus('Saving');

    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`${API_BASE}/api/workspace`, {
          method: 'PUT',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(workspace),
        });

        if (!response.ok) {
          throw new Error('Workspace could not be saved.');
        }

        setSavingStatus('Saved');
      } catch (error) {
        console.error('Workspace saving error:', error);
        setSavingStatus('Save failed');
      }
    }, 800);

    return () => window.clearTimeout(timer);
  }, [
    workspaceLoaded,
    folders,
    sourceAccounts,
    destinationAccounts,
    posts,
    drafts,
    queue,
    approvedIds,
    authToken,
    authUser,
    authHeaders,
  ]);

  // --------------------------------------------------
  // STATISTICS AND FILTERS
  // --------------------------------------------------

  const totalImages = posts.reduce(
    (total, post) => total + (post.images?.length || 0),
    0
  );

  const reviewDrafts = useMemo(
    () =>
      drafts.filter(
        (draft) =>
          draft.status !== 'Queued' &&
          draft.status !== 'Approved'
      ),
    [drafts]
  );

  const filteredPosts = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    return posts.filter((post) => {
      const matchesSearch =
        !query ||
        `${post.username || ''} ${post.caption || ''} ${post.sourceAccountUsername || ''} ${post.folderName || ''}`
          .toLowerCase()
          .includes(query);

      const matchesAccount =
        selectedSourceFilter === 'all' ||
        post.sourceAccountId === selectedSourceFilter;

      const matchesFolder =
        selectedFolderFilter === 'all' ||
        post.folderId === selectedFolderFilter;

      return matchesSearch && matchesAccount && matchesFolder;
    });
  }, [
    posts,
    searchTerm,
    selectedSourceFilter,
    selectedFolderFilter,
  ]);

  // --------------------------------------------------
  // CREATE AND MANAGE FOLDERS
  // --------------------------------------------------

  const createFolder = () => {
    const name = newFolderName.trim();

    if (!name) {
      notify('Enter a name for the new folder.', 'error');
      return;
    }

    if (
      folders.some(
        (folder) =>
          folder.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      notify('A folder with this name already exists.', 'error');
      return;
    }

    const folder = {
      id: makeId('folder'),
      name,
      sourceAccountIds: [],
      destinationAccountId: '',
      createdAt: new Date().toISOString(),
    };

    setFolders((current) => [...current, folder]);
    setFetchFolderId(folder.id);
    setNewFolderName('');

    notify(
      `Folder "${name}" created. You can now add Instagram sources to it.`,
      'success'
    );
  };

  const renameFolder = (folder) => {
    const name = window.prompt(
      'Enter the new folder name:',
      folder.name
    );

    if (name === null) return;

    const cleanName = name.trim();

    if (!cleanName) {
      notify('Folder name cannot be empty.', 'error');
      return;
    }

    if (
      folders.some(
        (item) =>
          item.id !== folder.id &&
          item.name.toLowerCase() === cleanName.toLowerCase()
      )
    ) {
      notify('Another folder already has that name.', 'error');
      return;
    }

    setFolders((current) =>
      current.map((item) =>
        item.id === folder.id
          ? { ...item, name: cleanName }
          : item
      )
    );

    setPosts((current) =>
      current.map((post) =>
        post.folderId === folder.id
          ? { ...post, folderName: cleanName }
          : post
      )
    );

    setDrafts((current) =>
      current.map((post) =>
        post.folderId === folder.id
          ? { ...post, folderName: cleanName }
          : post
      )
    );

    setQueue((current) =>
      current.map((post) =>
        post.folderId === folder.id
          ? { ...post, folderName: cleanName }
          : post
      )
    );

    notify('Folder renamed.', 'success');
  };

  // DELETE FOLDER AND ALL ASSOCIATED CONTENT.
  const deleteFolder = (folder) => {
    const folderOriginals = posts.filter(
      (post) => post.folderId === folder.id
    );

    const originalIds = new Set(
      folderOriginals.map((post) => post.id)
    );

    const folderDrafts = drafts.filter(
      (draft) =>
        draft.folderId === folder.id ||
        originalIds.has(draft.originalPostId)
    );

    const draftIds = new Set(
      folderDrafts.map((draft) => draft.id)
    );

    const folderQueue = queue.filter(
      (item) =>
        item.folderId === folder.id ||
        draftIds.has(item.id) ||
        originalIds.has(item.originalPostId)
    );

    const confirmed = window.confirm(
      `Are you sure you want to delete the folder "${folder.name}"?\n\n` +
      `This will permanently delete:\n` +
      `• ${folderOriginals.length} original post(s)\n` +
      `• ${folderDrafts.length} edited draft(s)\n` +
      `• ${folderQueue.length} approval queue item(s)\n\n` +
      `Associated approval records will also be removed.\n\n` +
      `Other folders and destination Instagram accounts will remain untouched.\n\n` +
      `This action cannot be undone.`
    );

    if (!confirmed) return;

    // Remove original posts belonging to this folder.
    setPosts((current) =>
      current.filter((post) => post.folderId !== folder.id)
    );

    // Remove drafts belonging to this folder or its original posts.
    setDrafts((current) =>
      current.filter(
        (draft) =>
          draft.folderId !== folder.id &&
          !originalIds.has(draft.originalPostId)
      )
    );

    // Remove queue entries belonging to the folder or deleted drafts.
    setQueue((current) =>
      current.filter(
        (item) =>
          item.folderId !== folder.id &&
          !draftIds.has(item.id) &&
          !originalIds.has(item.originalPostId)
      )
    );

    // Remove approval records for the deleted drafts.
    setApprovedIds((current) =>
      current.filter((id) => !draftIds.has(id))
    );

    // Remove deleted originals from bulk selection.
    setSelectedDeleteIds((current) =>
      current.filter((id) => !originalIds.has(id))
    );

    // Close the editor if it is showing a deleted draft.
    if (draftIds.has(selectedPostId)) {
      closePost();
    }

    // Remove only the selected folder.
    setFolders((current) =>
      current.filter((item) => item.id !== folder.id)
    );

    // Select another folder for fetching if necessary.
    if (fetchFolderId === folder.id) {
      const replacement = folders.find(
        (item) => item.id !== folder.id
      );

      setFetchFolderId(replacement?.id || '');
    }

    // Reset the library folder filter if necessary.
    if (selectedFolderFilter === folder.id) {
      setSelectedFolderFilter('all');
    }

    notify(
      `Folder "${folder.name}" and its associated content have been deleted.`,
      'success'
    );
  };

  const setFolderDestination = (
    folderId,
    destinationAccountId
  ) => {
    setFolders((current) =>
      current.map((folder) =>
        folder.id === folderId
          ? { ...folder, destinationAccountId }
          : folder
      )
    );

    notify(
      destinationAccountId
        ? 'Folder default destination updated. Posts with individual destinations are unchanged.'
        : 'Folder default destination cleared.',
      'success'
    );
  };

  const toggleFolderSource = (
    folderId,
    sourceAccountId,
    checked
  ) => {
    setFolders((current) =>
      current.map((folder) => {
        if (folder.id !== folderId) return folder;

        const ids = new Set(folder.sourceAccountIds || []);

        if (checked) ids.add(sourceAccountId);
        else ids.delete(sourceAccountId);

        return { ...folder, sourceAccountIds: [...ids] };
      })
    );
  };

  // --------------------------------------------------
  // FETCH POSTS INTO A SELECTED FOLDER
  // --------------------------------------------------

  const handleFetch = async (event) => {
    event.preventDefault();

    if (
      !fetchFolderId ||
      !folders.some((folder) => folder.id === fetchFolderId)
    ) {
      notify('Create or select a folder before fetching posts.', 'error');
      return;
    }

    if (!username.trim() || !startDate || !endDate) {
      notify(
        'Enter an Instagram username and select both dates.',
        'error'
      );
      return;
    }

    if (new Date(startDate) > new Date(endDate)) {
      notify(
        'The start date cannot be later than the end date.',
        'error'
      );
      return;
    }

    const cleanUsername = username.trim().replace(/^@/, '');
    const sourceAccountId = cleanUsername.toLowerCase();
    const targetFolder = folders.find(
      (folder) => folder.id === fetchFolderId
    );

    setLoading(true);

    notify(
      `Fetching posts from @${cleanUsername} into "${targetFolder.name}"…`
    );

    try {
      const response = await fetch(`${API_BASE}/api/posts`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          username: cleanUsername,
          startDate,
          endDate,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Unable to fetch posts.');
      }

      const now = new Date().toISOString();

      const normalized = (data.posts || []).map((post, index) => {
        const originalId = String(
          post.id ||
          post.shortCode ||
          `post-${Date.now()}-${index}`
        );

        return {
          ...post,
          id: `${fetchFolderId}::${sourceAccountId}::${originalId}`,
          originalPostId: originalId,
          folderId: fetchFolderId,
          folderName: targetFolder.name,
          sourceAccountId,
          sourceAccountUsername: cleanUsername,
          destinationAccountId: '',
          destinationMode: 'inherit',
          images: Array.isArray(post.images)
            ? [...post.images]
            : [],
          caption: post.caption || '',
          status: 'Original',
          fetchedAt: now,
        };
      });

      setSourceAccounts((current) => {
        const exists = current.some(
          (account) => account.id === sourceAccountId
        );

        if (exists) {
          return current.map((account) =>
            account.id === sourceAccountId
              ? {
                  ...account,
                  username: cleanUsername,
                  lastFetched: now,
                }
              : account
          );
        }

        return [
          ...current,
          {
            id: sourceAccountId,
            username: cleanUsername,
            label: `@${cleanUsername}`,
            createdAt: now,
            lastFetched: now,
          },
        ];
      });

      setFolders((current) =>
        current.map((folder) =>
          folder.id === fetchFolderId
            ? {
                ...folder,
                sourceAccountIds: [
                  ...new Set([
                    ...(folder.sourceAccountIds || []),
                    sourceAccountId,
                  ]),
                ],
              }
            : folder
        )
      );

      let addedCount = 0;

      setPosts((current) => {
        const existingIds = new Set(
          current.map((post) => post.id)
        );

        const newPosts = normalized.filter(
          (post) => !existingIds.has(post.id)
        );

        addedCount = newPosts.length;

        return [...newPosts, ...current];
      });

      setSelectedFolderFilter(fetchFolderId);
      setSelectedSourceFilter(sourceAccountId);
      setSelectedDeleteIds([]);
      setActivePage('library');

      notify(
        addedCount
          ? `Added ${addedCount} new post(s) from @${cleanUsername} to "${targetFolder.name}". Existing posts were kept.`
          : `No new posts were added. These posts may already exist in "${targetFolder.name}".`,
        addedCount ? 'success' : 'info'
      );

      setUsername('');
    } catch (error) {
      notify(error.message || 'Unable to fetch posts.', 'error');
    } finally {
      setLoading(false);
    }
  };

  // --------------------------------------------------
  // OPEN ORIGINAL / EDITED POSTS
  // --------------------------------------------------

  const openDraft = (draftId) => {
    const draft = drafts.find(
      (item) => item.id === draftId
    );

    if (!draft) {
      notify(
        'This edited draft could not be found. Refresh and try again.',
        'error'
      );
      return;
    }

    setSelectedPostId(draft.id);
    setCurrentImage(0);
    setCaptionDraft(draft.caption || '');
    setCropOpen(false);
    setCroppedAreaPixels(null);
  };

  const openOriginalPost = (originalPost) => {
    if (!originalPost) return;

    const existingDraft = drafts.find(
      (draft) =>
        draft.originalPostId === originalPost.id &&
        draft.sourceAccountId === originalPost.sourceAccountId
    );

    if (existingDraft) {
      openDraft(existingDraft.id);
      return;
    }

    const newDraft = {
      ...originalPost,
      id: makeId('draft'),
      originalPostId: originalPost.id,
      folderId: originalPost.folderId || '',
      folderName:
        originalPost.folderName ||
        getFolderName(originalPost.folderId),
      sourceAccountId: originalPost.sourceAccountId || '',
      sourceAccountUsername:
        originalPost.sourceAccountUsername ||
        originalPost.username ||
        '',
      destinationAccountId: '',
      destinationMode: 'inherit',
      images: [...(originalPost.images || [])],
      caption: originalPost.caption || '',
      status: 'Review',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setDrafts((current) => [...current, newDraft]);
    setSelectedPostId(newDraft.id);
    setCurrentImage(0);
    setCaptionDraft(newDraft.caption);
    setCropOpen(false);
  };

  const closePost = () => {
    setSelectedPostId(null);
    setCurrentImage(0);
    setCaptionDraft('');
    setCropOpen(false);
    setCroppedAreaPixels(null);
  };

  // --------------------------------------------------
  // UPDATE DRAFTS AND DESTINATIONS
  // --------------------------------------------------

  const updatePost = (postId, changes) => {
    const updatedAt = new Date().toISOString();

    setDrafts((current) =>
      current.map((post) =>
        post.id === postId
          ? { ...post, ...changes, updatedAt }
          : post
      )
    );

    setQueue((current) =>
      current.map((post) =>
        post.id === postId
          ? { ...post, ...changes, updatedAt }
          : post
      )
    );
  };

  const saveCaption = () => {
    if (!selectedPost) return;

    updatePost(selectedPost.id, {
      caption: captionDraft,
    });

    notify(
      'Caption saved to the edited copy. Original unchanged.',
      'success'
    );
  };

  const assignPostDestination = (
    postId,
    destinationAccountId
  ) => {
    const changes = destinationAccountId
      ? {
          destinationAccountId,
          destinationMode: 'individual',
        }
      : {
          destinationAccountId: '',
          destinationMode: 'inherit',
        };

    setPosts((current) =>
      current.map((post) =>
        post.id === postId
          ? { ...post, ...changes }
          : post
      )
    );

    updatePost(postId, changes);

    notify(
      destinationAccountId
        ? 'Individual post destination assigned.'
        : 'Post now inherits its folder destination.',
      'success'
    );
  };

  const assignBulkDestination = () => {
    if (!selectedDeleteIds.length) {
      notify(
        'Select posts before applying a bulk destination.',
        'error'
      );
      return;
    }

    const destinationId = bulkDestinationId;

    setPosts((current) =>
      current.map((post) =>
        selectedDeleteIds.includes(post.id)
          ? {
              ...post,
              destinationAccountId: destinationId,
              destinationMode: destinationId
                ? 'individual'
                : 'inherit',
            }
          : post
      )
    );

    const selectedIds = new Set(selectedDeleteIds);

    setDrafts((current) =>
      current.map((draft) =>
        selectedIds.has(draft.originalPostId)
          ? {
              ...draft,
              destinationAccountId: destinationId,
              destinationMode: destinationId
                ? 'individual'
                : 'inherit',
            }
          : draft
      )
    );

    setQueue((current) =>
      current.map((item) =>
        selectedIds.has(item.originalPostId)
          ? {
              ...item,
              destinationAccountId: destinationId,
              destinationMode: destinationId
                ? 'individual'
                : 'inherit',
            }
          : item
      )
    );

    setSelectedDeleteIds([]);
    setBulkDestinationId('');

    notify(
      destinationId
        ? 'Destination applied to all selected posts.'
        : 'Selected posts now inherit their folder destinations.',
      'success'
    );
  };

  // --------------------------------------------------
  // IMAGE MANAGEMENT AND CROPPING
  // --------------------------------------------------

  const removeCurrentImage = () => {
    if (!selectedPost || selectedPost.images.length <= 1) {
      notify('Keep at least one image in a post.', 'error');
      return;
    }

    const updatedImages = selectedPost.images.filter(
      (_, index) => index !== currentImage
    );

    updatePost(selectedPost.id, {
      images: updatedImages,
    });

    setCurrentImage((index) =>
      Math.min(index, updatedImages.length - 1)
    );

    notify('Image removed from the edited copy.', 'success');
  };

  const openCropEditor = () => {
    if (!selectedPost?.images?.[currentImage]) {
      notify('Select an image before cropping.', 'error');
      return;
    }

    const image = new Image();
    const source = getCropImageSource(
      selectedPost.images[currentImage]
    );

    if (!source.startsWith('data:') && !source.startsWith('blob:')) {
      image.crossOrigin = 'anonymous';
    }

    image.onload = () => {
      const ratio =
        image.naturalWidth / image.naturalHeight || 1;

      setOriginalAspect(ratio);
      setAspect(ratio);
      setCrop({ x: 0, y: 0 });
      setZoom(1);
      setCroppedAreaPixels(null);
      setCropOpen(true);
    };

    image.onerror = () => {
      notify(
        'Could not load this image for cropping. Check the backend image proxy.',
        'error'
      );
    };

    image.src = source;
  };

  const onCropComplete = useCallback((_, croppedPixels) => {
    setCroppedAreaPixels(croppedPixels);
  }, []);

  const applyCrop = async () => {
    if (!selectedPost || !croppedAreaPixels) {
      notify('Adjust the crop area before applying it.', 'error');
      return;
    }

    setCropping(true);

    try {
      const croppedImage = await getCroppedImg(
        getCropImageSource(selectedPost.images[currentImage]),
        croppedAreaPixels
      );

      const updatedImages = [...selectedPost.images];
      updatedImages[currentImage] = croppedImage;

      updatePost(selectedPost.id, {
        images: updatedImages,
      });

      setCropOpen(false);
      setCroppedAreaPixels(null);
      setZoom(1);
      setCrop({ x: 0, y: 0 });

      notify(
        'Cropped image saved to the edited copy.',
        'success'
      );
    } catch (error) {
      notify(error.message || 'Could not crop this image.', 'error');
    } finally {
      setCropping(false);
    }
  };

  // --------------------------------------------------
  // CAPTION AND DOWNLOADS
  // --------------------------------------------------

  const copyCaption = async (caption) => {
    try {
      await navigator.clipboard.writeText(caption || '');
      notify('Caption copied.', 'success');
    } catch {
      notify('Could not copy the caption.', 'error');
    }
  };

  const downloadAllImages = async (post) => {
    if (!post?.images?.length) {
      notify('There are no images available to download.', 'error');
      return;
    }

    setDownloading(true);
    notify('Preparing individual picture downloads…');

    let successful = 0;

    try {
      for (let index = 0; index < post.images.length; index += 1) {
        const response = await fetch(
          getCropImageSource(post.images[index])
        );

        if (!response.ok) {
          throw new Error(
            `Image ${index + 1} could not be downloaded.`
          );
        }

        const blob = await response.blob();
        const type = blob.type || '';

        let extension = 'jpg';

        if (type.includes('png')) extension = 'png';
        if (type.includes('webp')) extension = 'webp';

        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');

        link.href = objectUrl;
        link.download =
          `instavault-${post.shortCode || post.originalPostId || post.id}-image-${index + 1}.${extension}`;

        document.body.appendChild(link);
        link.click();
        link.remove();

        window.setTimeout(
          () => URL.revokeObjectURL(objectUrl),
          60000
        );

        successful++;

        await new Promise((resolve) =>
          window.setTimeout(resolve, 450)
        );
      }

      notify(
        `${successful} individual picture${successful === 1 ? '' : 's'} downloaded.`,
        'success'
      );
    } catch (error) {
      notify(
        `Downloaded ${successful} image(s). ${error.message}`,
        'error'
      );
    } finally {
      setDownloading(false);
    }
  };

  // --------------------------------------------------
  // APPROVAL QUEUE
  // --------------------------------------------------

  const addToQueue = (draftId) => {
    const draft = drafts.find(
      (item) => item.id === draftId
    );

    if (!draft) {
      notify('The edited draft could not be found.', 'error');
      return;
    }

    const finalDraft = {
      ...draft,
      caption:
        selectedPostId === draft.id
          ? captionDraft
          : draft.caption || '',
      images: [...(draft.images || [])],
      status: 'Queued',
      updatedAt: new Date().toISOString(),
    };

    setDrafts((current) =>
      current.map((item) =>
        item.id === finalDraft.id ? finalDraft : item
      )
    );

    setQueue((current) => {
      const exists = current.some(
        (item) => item.id === finalDraft.id
      );

      return exists
        ? current.map((item) =>
            item.id === finalDraft.id ? finalDraft : item
          )
        : [...current, finalDraft];
    });

    notify(
      'Edited post added to the approval queue.',
      'success'
    );
  };

  const removeFromQueue = (postId) => {
    setQueue((current) =>
      current.filter((post) => post.id !== postId)
    );

    setDrafts((current) =>
      current.map((post) =>
        post.id === postId
          ? { ...post, status: 'Review' }
          : post
      )
    );

    notify('Post returned to Moderation.', 'success');
  };

  const markApproved = (post) => {
    const destinationId = getEffectiveDestination(post);

    if (!destinationId) {
      notify(
        'Assign a destination to this post or its folder before approving it.',
        'error'
      );
      return;
    }

    setApprovedIds((current) =>
      current.includes(post.id)
        ? current
        : [...current, post.id]
    );

    setQueue((current) =>
      current.filter((item) => item.id !== post.id)
    );

    setDrafts((current) =>
      current.map((item) =>
        item.id === post.id
          ? { ...item, status: 'Approved' }
          : item
      )
    );

    notify(
      'Edited post approved in InstaVault. It has not been published to Instagram.',
      'success'
    );
  };

  // --------------------------------------------------
  // DELETE POSTS AND ACCOUNTS
  // --------------------------------------------------

  const closeIfDraftDeleted = (ids) => {
    if (ids.has(selectedPostId)) closePost();
  };

  const deleteOriginalPost = (post) => {
    const relatedDrafts = drafts.filter(
      (draft) =>
        draft.originalPostId === post.id ||
        draft.id === post.id
    );

    if (!window.confirm(
      `Delete this original post from @${post.sourceAccountUsername || post.username} and its ${relatedDrafts.length} related draft(s)?`
    )) return;

    const relatedIds = new Set(
      relatedDrafts.map((draft) => draft.id)
    );

    setPosts((current) =>
      current.filter((item) => item.id !== post.id)
    );

    setDrafts((current) =>
      current.filter((item) => !relatedIds.has(item.id))
    );

    setQueue((current) =>
      current.filter((item) => !relatedIds.has(item.id))
    );

    setApprovedIds((current) =>
      current.filter((id) => !relatedIds.has(id))
    );

    setSelectedDeleteIds((current) =>
      current.filter((id) => id !== post.id)
    );

    closeIfDraftDeleted(relatedIds);

    notify(
      'Original post and related working copies deleted from InstaVault.',
      'success'
    );
  };

  const deleteDraft = (draft) => {
    if (!window.confirm(
      'Delete this edited draft? The original post in Content Library will remain unchanged.'
    )) return;

    const ids = new Set([draft.id]);

    setDrafts((current) =>
      current.filter((item) => item.id !== draft.id)
    );

    setQueue((current) =>
      current.filter((item) => item.id !== draft.id)
    );

    setApprovedIds((current) =>
      current.filter((id) => id !== draft.id)
    );

    closeIfDraftDeleted(ids);

    notify(
      'Edited draft deleted. Original post preserved.',
      'success'
    );
  };

  const deleteSelectedPosts = () => {
    if (!selectedDeleteIds.length) {
      notify('Select at least one post first.', 'error');
      return;
    }

    if (!window.confirm(
      `Delete ${selectedDeleteIds.length} selected original post(s) and their related drafts and queue items?`
    )) return;

    const selected = new Set(selectedDeleteIds);

    const relatedIds = new Set(
      drafts
        .filter((draft) =>
          selected.has(draft.originalPostId)
        )
        .map((draft) => draft.id)
    );

    setPosts((current) =>
      current.filter((post) => !selected.has(post.id))
    );

    setDrafts((current) =>
      current.filter((draft) => !relatedIds.has(draft.id))
    );

    setQueue((current) =>
      current.filter((item) => !relatedIds.has(item.id))
    );

    setApprovedIds((current) =>
      current.filter((id) => !relatedIds.has(id))
    );

    closeIfDraftDeleted(relatedIds);
    setSelectedDeleteIds([]);

    notify(
      `${selected.size} original post(s) deleted.`,
      'success'
    );
  };

  const deleteOlderPosts = () => {
    if (!olderThanDate) {
      notify('Choose a date first.', 'error');
      return;
    }

    const oldPosts = posts.filter(
      (post) =>
        post.timestamp &&
        new Date(post.timestamp) <
          new Date(`${olderThanDate}T00:00:00`)
    );

    if (!oldPosts.length) {
      notify(
        'No posts were found before that date.',
        'info'
      );
      return;
    }

    if (!window.confirm(
      `Delete ${oldPosts.length} original post(s) fetched before ${olderThanDate}, including related drafts and queue items?`
    )) return;

    const oldIds = new Set(
      oldPosts.map((post) => post.id)
    );

    const relatedIds = new Set(
      drafts
        .filter((draft) =>
          oldIds.has(draft.originalPostId)
        )
        .map((draft) => draft.id)
    );

    setPosts((current) =>
      current.filter((post) => !oldIds.has(post.id))
    );

    setDrafts((current) =>
      current.filter((draft) => !relatedIds.has(draft.id))
    );

    setQueue((current) =>
      current.filter((item) => !relatedIds.has(item.id))
    );

    setApprovedIds((current) =>
      current.filter((id) => !relatedIds.has(id))
    );

    closeIfDraftDeleted(relatedIds);
    setSelectedDeleteIds([]);

    notify(
      `${oldPosts.length} old post(s) deleted.`,
      'success'
    );
  };

  const deleteSourceAccount = (account) => {
    const sourcePosts = posts.filter(
      (post) => post.sourceAccountId === account.id
    );

    const sourceDrafts = drafts.filter(
      (draft) => draft.sourceAccountId === account.id
    );

    if (!window.confirm(
      `Remove @${account.username} and delete its ${sourcePosts.length} original post(s) and ${sourceDrafts.length} draft(s) from this workspace?`
    )) return;

    const draftIds = new Set(
      sourceDrafts.map((draft) => draft.id)
    );

    setSourceAccounts((current) =>
      current.filter((item) => item.id !== account.id)
    );

    setFolders((current) =>
      current.map((folder) => ({
        ...folder,
        sourceAccountIds: (
          folder.sourceAccountIds || []
        ).filter((id) => id !== account.id),
      }))
    );

    setPosts((current) =>
      current.filter(
        (post) => post.sourceAccountId !== account.id
      )
    );

    setDrafts((current) =>
      current.filter(
        (draft) => draft.sourceAccountId !== account.id
      )
    );

    setQueue((current) =>
      current.filter((item) => !draftIds.has(item.id))
    );

    setApprovedIds((current) =>
      current.filter((id) => !draftIds.has(id))
    );

    closeIfDraftDeleted(draftIds);

    if (selectedSourceFilter === account.id) {
      setSelectedSourceFilter('all');
    }

    notify(
      `Source account @${account.username} removed.`,
      'success'
    );
  };

  const removeDestinationAccount = (account) => {
    const usedByFolder = folders.some(
      (folder) =>
        folder.destinationAccountId === account.id
    );

    const usedByPost =
      posts.some(
        (post) =>
          post.destinationMode === 'individual' &&
          post.destinationAccountId === account.id
      ) ||
      drafts.some(
        (post) =>
          post.destinationMode === 'individual' &&
          post.destinationAccountId === account.id
      );

    if (usedByFolder || usedByPost) {
      notify(
        'This destination is assigned to a folder or individual posts. Change those assignments before deleting it.',
        'error'
      );
      return;
    }

    if (!window.confirm(
      `Remove destination account @${account.username}?`
    )) return;

    setDestinationAccounts((current) =>
      current.filter((item) => item.id !== account.id)
    );

    notify('Destination account removed.', 'success');
  };

  // --------------------------------------------------
  // SHARED POST CARD RENDERING
  // --------------------------------------------------

  const renderPostCards = (items, mode = 'original') => (
    items.length ? (
      <div className="post-grid">
        {items.map((post) => {
          const effectiveDestination =
            getEffectiveDestination(post);

          return (
            <article className="post-card" key={post.id}>
              {mode === 'original' && (
                <label className="post-select-control">
                  <input
                    type="checkbox"
                    checked={selectedDeleteIds.includes(post.id)}
                    onChange={(event) => {
                      setSelectedDeleteIds((current) =>
                        event.target.checked
                          ? [...current, post.id]
                          : current.filter(
                              (id) => id !== post.id
                            )
                      );
                    }}
                  />
                  <span>Select</span>
                </label>
              )}

              <button
                className="post-image-button"
                type="button"
                onClick={() =>
                  mode === 'original'
                    ? openOriginalPost(post)
                    : openDraft(post.id)
                }
                aria-label="Open post"
              >
                {post.images?.[0] ? (
                  <img
                    src={getCropImageSource(post.images[0])}
                    alt="Instagram post preview"
                    loading="lazy"
                  />
                ) : (
                  <span className="image-placeholder">
                    No image
                  </span>
                )}

                <span className="image-pill">
                  {post.images?.length || 0} image
                  {post.images?.length === 1 ? '' : 's'}
                </span>
              </button>

              <div className="post-card-body">
                <div className="post-card-top">
                  <strong>
                    @{post.username || 'instagram-user'}
                  </strong>

                  <span
                    className={`status-pill status-${(
                      post.status || 'Review'
                    ).toLowerCase()}`}
                  >
                    {post.status || 'Original'}
                  </span>
                </div>

                <p className="post-caption-preview">
                  {post.caption || 'No caption available.'}
                </p>

                <small>
                  Folder: {getFolderName(post.folderId)}
                </small>

                <small>
                  Source: @{post.sourceAccountUsername || post.username}
                </small>

                <small>
                  Destination: @{getDestinationName(effectiveDestination)}
                </small>

                <small>
                  {post.timestamp
                    ? new Date(post.timestamp).toLocaleDateString()
                    : 'Date unavailable'}
                </small>

                <div className="post-card-actions">
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={() =>
                      mode === 'original'
                        ? openOriginalPost(post)
                        : openDraft(post.id)
                    }
                  >
                    {mode === 'original'
                      ? 'Create / Review draft'
                      : 'Edit draft'}
                  </button>

                  {mode === 'original' ? (
                    <button
                      className="button button-danger-outline"
                      type="button"
                      onClick={() => deleteOriginalPost(post)}
                    >
                      Delete
                    </button>
                  ) : (
                    <button
                      className="button button-danger-outline"
                      type="button"
                      onClick={() => deleteDraft(post)}
                    >
                      Delete draft
                    </button>
                  )}
                </div>

                {mode === 'original' && (
                  <button
                    className="button button-primary full-button"
                    type="button"
                    onClick={() => {
                      const existing = drafts.find(
                        (draft) =>
                          draft.originalPostId === post.id &&
                          draft.sourceAccountId === post.sourceAccountId
                      );

                      if (existing) {
                        addToQueue(existing.id);
                      } else {
                        openOriginalPost(post);

                        notify(
                          'Edit the new draft before adding it to the queue.',
                          'info'
                        );
                      }
                    }}
                  >
                    Create draft / Add existing draft to queue
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    ) : (
      <div className="empty-state">
        <span className="empty-icon">▣</span>
        <h3>No posts to show</h3>
        <p>
          Fetch posts into a folder to start reviewing content.
        </p>
      </div>
    )
  );

  const renderDraftsGroupedByFolder = (items) => (
    folders.length ? (
      folders.map((folder) => {
        const folderDrafts = items.filter(
          (draft) => draft.folderId === folder.id
        );

        if (!folderDrafts.length) return null;

        return (
          <section
            className="section-block"
            key={folder.id}
          >
            <div className="section-heading compact">
              <div>
                <h2>▰ {folder.name}</h2>
                <p>
                  {folderDrafts.length} edited draft(s) in this folder
                </p>
              </div>
            </div>

            {renderPostCards(folderDrafts, 'draft')}
          </section>
        );
      })
    ) : (
      <div className="empty-state">
        <h3>No folders yet</h3>
        <p>Create a folder before fetching Instagram posts.</p>
      </div>
    )
  );

  const pageTitle =
    NAV_ITEMS.find((item) => item.id === activePage)?.label ||
    'Dashboard';

  // --------------------------------------------------
  // MAIN INTERFACE
  // --------------------------------------------------

  if (!authReady) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#f7f8fc', fontFamily: 'Inter, sans-serif' }}>
        <div style={{ background: '#fff', padding: 32, borderRadius: 18, width: '100%', maxWidth: 420, textAlign: 'center', boxShadow: '0 12px 40px rgba(20, 30, 60, 0.08)' }}>
          <strong style={{ fontSize: 24, color: '#172033' }}>InstaVault</strong>
          <p style={{ color: '#667085' }}>Checking your secure session…</p>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 20, background: '#f7f8fc', fontFamily: 'Inter, sans-serif' }}>
        <form onSubmit={handleAuthSubmit} style={{ width: '100%', maxWidth: 430, boxSizing: 'border-box', background: '#fff', padding: 32, borderRadius: 18, boxShadow: '0 12px 40px rgba(20, 30, 60, 0.08)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
            <div style={{ width: 46, height: 46, display: 'grid', placeItems: 'center', borderRadius: 13, color: '#fff', fontWeight: 800, background: 'linear-gradient(135deg, #6658d3, #8d62e8)' }}>IV</div>
            <div>
              <h1 style={{ margin: 0, color: '#172033', fontSize: 25 }}>InstaVault</h1>
              <span style={{ color: '#7b8498', fontSize: 11, letterSpacing: 1.2 }}>CONTENT WORKSPACE</span>
            </div>
          </div>
          <h2 style={{ margin: '0 0 8px', color: '#172033', fontSize: 22 }}>{authMode === 'register' ? 'Create your account' : 'Welcome back'}</h2>
          <p style={{ margin: '0 0 22px', color: '#667085', lineHeight: 1.5 }}>{authMode === 'register' ? 'Create a private InstaVault workspace to organise your Instagram content.' : 'Sign in to access your private InstaVault workspace.'}</p>
          <label style={{ display: 'block', marginBottom: 7, color: '#344054', fontSize: 13, fontWeight: 600 }}>Username</label>
          <input autoComplete="username" value={authUsername} onChange={(event) => setAuthUsername(event.target.value)} placeholder="Enter your username" required style={{ width: '100%', boxSizing: 'border-box', padding: '13px 14px', border: '1px solid #d0d5dd', borderRadius: 9, marginBottom: 16, fontSize: 15 }} />
          <label style={{ display: 'block', marginBottom: 7, color: '#344054', fontSize: 13, fontWeight: 600 }}>Password</label>
          <input type="password" autoComplete={authMode === 'register' ? 'new-password' : 'current-password'} value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} placeholder="Enter your password" required minLength={8} style={{ width: '100%', boxSizing: 'border-box', padding: '13px 14px', border: '1px solid #d0d5dd', borderRadius: 9, marginBottom: 16, fontSize: 15 }} />
          {authError && <p role="alert" style={{ color: '#b42318', background: '#fef3f2', padding: 11, borderRadius: 8, fontSize: 13 }}>{authError}</p>}
          <button type="submit" disabled={authBusy} style={{ width: '100%', padding: 14, border: 0, borderRadius: 9, background: '#6558d3', color: '#fff', fontSize: 15, fontWeight: 700, cursor: authBusy ? 'wait' : 'pointer', opacity: authBusy ? 0.7 : 1 }}>{authBusy ? 'Please wait…' : authMode === 'register' ? 'Create account' : 'Sign in'}</button>
          <p style={{ textAlign: 'center', color: '#667085', fontSize: 14, margin: '20px 0 0' }}>
            {authMode === 'register' ? 'Already have an account?' : 'New to InstaVault?'}{' '}
            <button type="button" onClick={() => { setAuthMode(authMode === 'register' ? 'login' : 'register'); setAuthError(''); }} style={{ border: 0, background: 'none', color: '#5d50c8', fontWeight: 700, cursor: 'pointer' }}>{authMode === 'register' ? 'Sign in' : 'Create an account'}</button>
          </p>
          <p style={{ margin: '18px 0 0', color: '#98a2b3', fontSize: 11, textAlign: 'center' }}>Your workspace is separated from other users.</p>
        </form>
      </div>
    );
  }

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

        <nav
          className="sidebar-nav"
          aria-label="Main navigation"
        >
          {NAV_ITEMS.map((item) => (
            <button
              className={`nav-item ${
                activePage === item.id ? 'active' : ''
              }`}
              key={item.id}
              type="button"
              onClick={() => setActivePage(item.id)}
            >
              <span className="nav-icon">{item.icon}</span>
              {item.label}

              {item.id === 'queue' && queue.length > 0 && (
                <span className="nav-count">
                  {queue.length}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
            <small style={{ color: '#c7c9d5', overflow: 'hidden', textOverflow: 'ellipsis' }}>Signed in: {authUser.username}</small>
            <button type="button" onClick={handleLogout} title="Sign out" style={{ border: '1px solid rgba(255,255,255,.25)', borderRadius: 7, padding: '5px 8px', color: '#fff', background: 'transparent', cursor: 'pointer' }}>Logout</button>
          </div>
          <div
            className={`connection-dot ${
              backendStatus === 'Connected' ? 'online' : ''
            }`}
          />

          <div>
            <strong>Backend {backendStatus}</strong>
            <small>
              {savingStatus === 'Saving'
                ? 'Saving workspace…'
                : savingStatus === 'Saved'
                  ? 'Workspace saved'
                  : savingStatus}
            </small>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-title">
            <span className="eyebrow">
              INSTAVAULT WORKSPACE
            </span>
            <h1>{pageTitle}</h1>
          </div>

          <div className="topbar-right">
            <span
              className={`connection-badge ${
                backendStatus === 'Connected' ? 'connected' : ''
              }`}
            >
              <i />
              {backendStatus}
            </span>

            <div className="avatar">IV</div>
          </div>
        </header>

        <div className="page-content">
          {message && (
            <div
              className={`notice notice-${messageType}`}
              role="status"
            >
              <span>{message}</span>

              <button
                type="button"
                onClick={() => setMessage('')}
                aria-label="Dismiss message"
              >
                ×
              </button>
            </div>
          )}

          {!workspaceLoaded && (
            <div className="notice notice-info">
              Loading your saved InstaVault workspace…
            </div>
          )}

          {/* DASHBOARD */}
          {activePage === 'dashboard' && (
            <>
              <section className="hero-panel">
                <div className="hero-copy">
                  <span className="hero-kicker">
                    YOUR CONTENT, UNDER CONTROL
                  </span>

                  <h2>
                    Collect. Curate. Prepare to publish.
                  </h2>

                  <p>
                    Bring Instagram posts into organised folders,
                    review every image, refine captions and prepare
                    content for publishing.
                  </p>

                  <button
                    className="button button-light"
                    type="button"
                    onClick={() => setActivePage('folders')}
                  >
                    Manage folders →
                  </button>
                </div>

                <div
                  className="hero-art"
                  aria-hidden="true"
                >
                  <div className="hero-orbit orbit-one" />
                  <div className="hero-orbit orbit-two" />
                  <div className="hero-tile">
                    ◎
                    <small>CONTENT</small>
                  </div>
                </div>
              </section>

              <section className="stats-grid">
                <div className="stat-card">
                  <span className="stat-symbol purple">▰</span>
                  <strong>{folders.length}</strong>
                  <span>Folders</span>
                </div>

                <div className="stat-card">
                  <span className="stat-symbol blue">▣</span>
                  <strong>{posts.length}</strong>
                  <span>Original posts</span>
                </div>

                <div className="stat-card">
                  <span className="stat-symbol amber">◷</span>
                  <strong>{queue.length}</strong>
                  <span>Awaiting approval</span>
                </div>

                <div className="stat-card">
                  <span className="stat-symbol green">✓</span>
                  <strong>{approvedIds.length}</strong>
                  <span>Approved drafts</span>
                </div>
              </section>

              <section className="panel fetch-panel">
                <div className="section-heading">
                  <div>
                    <span className="eyebrow">
                      APIFY SCRAPER
                    </span>
                    <h2>Fetch Instagram posts</h2>
                    <p>
                      Select a folder, enter a source account
                      and choose a date range.
                    </p>
                  </div>

                  <span className="panel-icon">⌕</span>
                </div>

                {folders.length ? (
                  <form
                    className="fetch-form"
                    onSubmit={handleFetch}
                  >
                    <label className="field">
                      <span>Save posts in folder</span>

                      <select
                        value={fetchFolderId}
                        onChange={(event) =>
                          setFetchFolderId(event.target.value)
                        }
                        required
                      >
                        <option value="">Select a folder</option>

                        {folders.map((folder) => (
                          <option
                            key={folder.id}
                            value={folder.id}
                          >
                            {folder.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="field">
                      <span>Instagram source username</span>

                      <div className="input-with-prefix">
                        <b>@</b>

                        <input
                          value={username}
                          onChange={(event) =>
                            setUsername(event.target.value)
                          }
                          placeholder="username"
                          autoComplete="off"
                        />
                      </div>
                    </label>

                    <label className="field">
                      <span>Start date</span>

                      <input
                        type="date"
                        value={startDate}
                        onChange={(event) =>
                          setStartDate(event.target.value)
                        }
                      />
                    </label>

                    <label className="field">
                      <span>End date</span>

                      <input
                        type="date"
                        value={endDate}
                        onChange={(event) =>
                          setEndDate(event.target.value)
                        }
                      />
                    </label>

                    <button
                      className="button button-primary fetch-button"
                      type="submit"
                      disabled={loading || !workspaceLoaded}
                    >
                      {loading ? (
                        <>
                          <span className="spinner" />
                          Fetching…
                        </>
                      ) : (
                        'Fetch posts'
                      )}
                    </button>

                    <p className="small-note">
                      You can fetch multiple different Instagram
                      sources into the same folder. A destination
                      account is not required.
                    </p>
                  </form>
                ) : (
                  <div className="empty-state">
                    <h3>Create your first folder</h3>
                    <p>
                      You need a folder before fetching Instagram posts.
                    </p>

                    <button
                      className="button button-primary"
                      type="button"
                      onClick={() => setActivePage('folders')}
                    >
                      + Create folder
                    </button>
                  </div>
                )}
              </section>

              <section className="section-block">
                <div className="section-heading compact">
                  <div>
                    <h2>Recently fetched</h2>
                    <p>
                      Your latest imported original content.
                    </p>
                  </div>

                  <button
                    className="text-button"
                    type="button"
                    onClick={() => setActivePage('library')}
                  >
                    View library →
                  </button>
                </div>

                {renderPostCards(posts.slice(0, 3), 'original')}
              </section>
            </>
          )}

          {/* FOLDERS */}
          {activePage === 'folders' && (
            <section className="section-block">
              <div className="section-heading">
                <div>
                  <span className="eyebrow">
                    CONTENT ORGANISATION
                  </span>

                  <h2>Your folders</h2>

                  <p>
                    Create folders for projects, clients or topics.
                    Each folder can contain several Instagram
                    source accounts.
                  </p>
                </div>
              </div>

              <div className="panel">
                <h3>Create a new folder</h3>

                <div className="deletion-actions">
                  <label className="field">
                    <span>Folder name</span>

                    <input
                      value={newFolderName}
                      onChange={(event) =>
                        setNewFolderName(event.target.value)
                      }
                      placeholder="e.g. Kenyatta University"
                    />
                  </label>

                  <button
                    className="button button-primary"
                    type="button"
                    onClick={createFolder}
                  >
                    + Create folder
                  </button>
                </div>
              </div>

              {folders.length ? (
                <div className="queue-list">
                  {folders.map((folder) => {
                    const folderPosts = posts.filter(
                      (post) => post.folderId === folder.id
                    );

                    const folderDraftCount = drafts.filter(
                      (draft) => draft.folderId === folder.id
                    ).length;

                    const folderSources = getFolderSourceIds(folder)
                      .map((id) =>
                        sourceAccounts.find(
                          (account) => account.id === id
                        )
                      )
                      .filter(Boolean);

                    return (
                      <div
                        className="panel folder-management-card"
                        key={folder.id}
                      >
                        <div className="section-heading compact">
                          <div>
                            <h2>▰ {folder.name}</h2>

                            <p>
                              {folderPosts.length} original posts ·{' '}
                              {folderDraftCount} edited drafts
                            </p>
                          </div>

                          <div className="queue-actions">
                            <button
                              className="button button-secondary"
                              type="button"
                              onClick={() => {
                                setFetchFolderId(folder.id);
                                setSelectedFolderFilter(folder.id);
                                setActivePage('dashboard');
                              }}
                            >
                              Fetch into folder
                            </button>

                            <button
                              className="button button-secondary"
                              type="button"
                              onClick={() => renameFolder(folder)}
                            >
                              Rename
                            </button>

                            <button
                              className="button button-danger-outline"
                              type="button"
                              onClick={() => deleteFolder(folder)}
                            >
                              Delete
                            </button>
                          </div>
                        </div>

                        <label className="field">
                          <span>
                            Default destination for this folder
                          </span>

                          <select
                            value={folder.destinationAccountId || ''}
                            onChange={(event) =>
                              setFolderDestination(
                                folder.id,
                                event.target.value
                              )
                            }
                          >
                            <option value="">
                              No default destination
                            </option>

                            {destinationAccounts.map((destination) => (
                              <option
                                key={destination.id}
                                value={destination.id}
                              >
                                @{destination.username}
                              </option>
                            ))}
                          </select>
                        </label>

                        <div className="field">
                          <span>
                            Instagram source accounts in this folder
                          </span>

                          {sourceAccounts.length ? (
                            <div className="source-checkbox-list">
                              {sourceAccounts.map((account) => (
                                <label
                                  className="post-select-control"
                                  key={`${folder.id}-${account.id}`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={getFolderSourceIds(folder).includes(
                                      account.id
                                    )}
                                    onChange={(event) =>
                                      toggleFolderSource(
                                        folder.id,
                                        account.id,
                                        event.target.checked
                                      )
                                    }
                                  />

                                  <span>@{account.username}</span>
                                </label>
                              ))}
                            </div>
                          ) : (
                            <small>
                              No source accounts have been fetched yet.
                            </small>
                          )}
                        </div>

                        <small>
                          Sources:{' '}
                          {folderSources.length
                            ? folderSources
                                .map((account) => `@${account.username}`)
                                .join(', ')
                            : 'No sources assigned'}
                        </small>

                        <small>
                          Destination inheritance: posts without an
                          individual destination use this folder's
                          default destination.
                        </small>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="empty-state">
                  <h3>No folders created</h3>
                  <p>
                    Create your first folder to begin organising content.
                  </p>
                </div>
              )}
            </section>
          )}

          {/* CONTENT LIBRARY */}
          {activePage === 'library' && (
            <section className="section-block">
              <div className="section-heading">
                <div>
                  <span className="eyebrow">
                    YOUR ORIGINAL CONTENT
                  </span>

                  <h2>Content library</h2>

                  <p>
                    Original fetched posts stay unchanged. Editing
                    takes place in separate drafts.
                  </p>
                </div>

                <button
                  className="button button-primary"
                  type="button"
                  onClick={() => setActivePage('dashboard')}
                >
                  + Fetch more
                </button>
              </div>

              <div className="toolbar">
                <div className="search-box">
                  <span>⌕</span>

                  <input
                    value={searchTerm}
                    onChange={(event) =>
                      setSearchTerm(event.target.value)
                    }
                    placeholder="Search usernames, captions or folders…"
                  />
                </div>

                <select
                  value={selectedFolderFilter}
                  onChange={(event) =>
                    setSelectedFolderFilter(event.target.value)
                  }
                >
                  <option value="all">All folders</option>

                  {folders.map((folder) => (
                    <option
                      key={folder.id}
                      value={folder.id}
                    >
                      {folder.name}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedSourceFilter}
                  onChange={(event) =>
                    setSelectedSourceFilter(event.target.value)
                  }
                >
                  <option value="all">All source accounts</option>

                  {sourceAccounts.map((account) => (
                    <option
                      key={account.id}
                      value={account.id}
                    >
                      @{account.username}
                    </option>
                  ))}
                </select>

                <span className="result-count">
                  {filteredPosts.length} original posts
                </span>
              </div>

              {selectedDeleteIds.length > 0 && (
                <div className="panel bulk-assignment-panel">
                  <h3>Bulk destination assignment</h3>

                  <p>
                    Apply one destination to all{' '}
                    {selectedDeleteIds.length} selected posts.
                    This creates individual assignments and
                    overrides their folder defaults.
                  </p>

                  <div className="deletion-actions">
                    <label className="field">
                      <span>Destination account</span>

                      <select
                        value={bulkDestinationId}
                        onChange={(event) =>
                          setBulkDestinationId(event.target.value)
                        }
                      >
                        <option value="">
                          Use each post's folder default
                        </option>

                        {destinationAccounts.map((account) => (
                          <option
                            key={account.id}
                            value={account.id}
                          >
                            @{account.username}
                          </option>
                        ))}
                      </select>
                    </label>

                    <button
                      className="button button-primary"
                      type="button"
                      onClick={assignBulkDestination}
                    >
                      Apply to selected
                    </button>
                  </div>
                </div>
              )}

              <div className="panel deletion-panel">
                <h3>Manage old content</h3>

                <p>
                  Select individual posts or remove older posts by date.
                  Deletion is permanent from this InstaVault workspace.
                </p>

                <div className="deletion-actions">
                  <button
                    className="button button-danger-outline"
                    type="button"
                    onClick={deleteSelectedPosts}
                    disabled={!selectedDeleteIds.length}
                  >
                    Delete selected ({selectedDeleteIds.length})
                  </button>

                  <label className="field">
                    <span>Delete posts fetched before</span>

                    <input
                      type="date"
                      value={olderThanDate}
                      onChange={(event) =>
                        setOlderThanDate(event.target.value)
                      }
                    />
                  </label>

                  <button
                    className="button button-danger-outline"
                    type="button"
                    onClick={deleteOlderPosts}
                    disabled={!olderThanDate}
                  >
                    Delete older posts
                  </button>
                </div>
              </div>

              {renderPostCards(filteredPosts, 'original')}
            </section>
          )}

          {/* MODERATION */}
          {activePage === 'moderation' && (
            <section className="section-block">
              <div className="section-heading">
                <div>
                  <span className="eyebrow">
                    EDITED CONTENT
                  </span>

                  <h2>Moderation workspace</h2>

                  <p>
                    Edited copies remain grouped under their folders
                    and original sources. Original images and captions
                    are unchanged.
                  </p>
                </div>

                <span className="queue-total">
                  {reviewDrafts.length} drafts to review
                </span>
              </div>

              {renderDraftsGroupedByFolder(reviewDrafts)}
            </section>
          )}

          {/* APPROVAL QUEUE */}
          {activePage === 'queue' && (
            <section className="section-block">
              <div className="section-heading">
                <div>
                  <span className="eyebrow">
                    REVIEW WORKFLOW
                  </span>

                  <h2>Approval queue</h2>

                  <p>
                    These are the exact edited copies saved in Moderation.
                  </p>
                </div>

                <span className="queue-total">
                  {queue.length} waiting
                </span>
              </div>

              {queue.length ? (
                <div className="queue-list">
                  {queue.map((post) => (
                    <div className="queue-row" key={post.id}>
                      <button
                        type="button"
                        className="post-image-button"
                        onClick={() => openDraft(post.id)}
                        aria-label="Open queued edited post"
                      >
                        {post.images?.[0] ? (
                          <img
                            src={getCropImageSource(post.images[0])}
                            alt="Edited queued post"
                          />
                        ) : (
                          <span className="image-placeholder">
                            No image
                          </span>
                        )}
                      </button>

                      <div className="queue-details">
                        <strong>
                          @{post.username || 'instagram-user'}
                        </strong>

                        <p>{post.caption || 'No caption'}</p>

                        <small>
                          Folder: {getFolderName(post.folderId)}
                        </small>

                        <small>
                          Source: @{post.sourceAccountUsername || post.username}
                        </small>

                        <small>
                          Destination: @{getDestinationName(
                            getEffectiveDestination(post)
                          )}
                        </small>

                        <small>
                          {post.images?.length || 0} edited image(s)
                        </small>
                      </div>

                      <div className="queue-actions">
                        <button
                          className="button button-secondary"
                          type="button"
                          onClick={() => openDraft(post.id)}
                        >
                          Review / Edit
                        </button>

                        <button
                          className="button button-primary"
                          type="button"
                          onClick={() => markApproved(post)}
                        >
                          Approve
                        </button>

                        <button
                          className="icon-button danger"
                          type="button"
                          onClick={() => removeFromQueue(post.id)}
                          aria-label="Return to moderation"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <span className="empty-icon">◷</span>

                  <h3>Your queue is clear</h3>

                  <p>
                    Add edited posts from Moderation when they are ready.
                  </p>

                  <button
                    className="button button-primary"
                    type="button"
                    onClick={() => setActivePage('moderation')}
                  >
                    Open Moderation
                  </button>
                </div>
              )}
            </section>
          )}

          {/* INSTAGRAM ACCOUNTS */}
          {activePage === 'accounts' && (
            <section className="section-block">
              <div className="section-heading">
                <div>
                  <span className="eyebrow">
                    ACCOUNT MANAGEMENT
                  </span>

                  <h2>Instagram accounts</h2>

                  <p>
                    Manage source accounts and destination accounts
                    separately. A source can be used in more than one folder.
                  </p>
                </div>
              </div>

              <div className="panel">
                <h3>Registered source accounts</h3>

                <p>
                  Source accounts are registered automatically when
                  you fetch posts. The same source can be added to
                  different folders.
                </p>

                {sourceAccounts.length ? (
                  <div className="queue-list">
                    {sourceAccounts.map((account) => {
                      const usedInFolders = folders.filter(
                        (folder) =>
                          (folder.sourceAccountIds || []).includes(
                            account.id
                          )
                      );

                      return (
                        <div
                          className="queue-row source-account-row"
                          key={account.id}
                        >
                          <div className="avatar">◎</div>

                          <div className="queue-details">
                            <strong>@{account.username}</strong>

                            <small>
                              Source Instagram account
                            </small>

                            <small>
                              Used in:{' '}
                              {usedInFolders.length
                                ? usedInFolders
                                    .map((folder) => folder.name)
                                    .join(', ')
                                : 'No folders'}
                            </small>

                            <small>
                              Last fetched:{' '}
                              {account.lastFetched
                                ? new Date(
                                    account.lastFetched
                                  ).toLocaleString()
                                : 'Not available'}
                            </small>
                          </div>

                          <div className="queue-actions">
                            <button
                              className="button button-secondary"
                              type="button"
                              onClick={() => {
                                setUsername(account.username);
                                setActivePage('dashboard');
                              }}
                            >
                              Fetch again
                            </button>

                            <button
                              className="button button-danger-outline"
                              type="button"
                              onClick={() => deleteSourceAccount(account)}
                            >
                              Delete source
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="empty-state">
                    <h3>No source accounts yet</h3>

                    <p>
                      Fetch posts from an Instagram profile to register it.
                    </p>
                  </div>
                )}
              </div>

              <div className="panel">
                <h3>Destination accounts</h3>

                <p>
                  Add the Instagram accounts that may receive prepared
                  content. They can be assigned to folders or individual posts.
                </p>

                <label className="field account-field">
                  <span>Destination account username</span>

                  <input
                    value={accountName}
                    onChange={(event) =>
                      setAccountName(event.target.value)
                    }
                    placeholder="e.g. mybusiness"
                  />
                </label>

                <button
                  className="button button-primary"
                  type="button"
                  onClick={() => {
                    const cleanName = accountName
                      .trim()
                      .replace(/^@/, '');

                    if (!cleanName) {
                      notify(
                        'Enter a destination account username.',
                        'error'
                      );
                      return;
                    }

                    const accountId =
                      `destination-${cleanName.toLowerCase()}`;

                    if (
                      destinationAccounts.some(
                        (account) => account.id === accountId
                      )
                    ) {
                      notify(
                        'This destination account already exists.',
                        'info'
                      );
                      return;
                    }

                    setDestinationAccounts((current) => [
                      ...current,
                      {
                        id: accountId,
                        username: cleanName,
                        label: `@${cleanName}`,
                        status: 'Planning only',
                        createdAt: new Date().toISOString(),
                      },
                    ]);

                    setAccountName('');

                    notify(
                      'Destination account added.',
                      'success'
                    );
                  }}
                >
                  + Add destination account
                </button>

                {destinationAccounts.length ? (
                  <div className="queue-list">
                    {destinationAccounts.map((account) => (
                      <div
                        className="queue-row"
                        key={account.id}
                      >
                        <div className="avatar">◎</div>

                        <div className="queue-details">
                          <strong>@{account.username}</strong>
                          <small>Destination account</small>
                          <small>
                            {account.status || 'Planning only'}
                          </small>
                        </div>

                        <button
                          className="button button-danger-outline"
                          type="button"
                          onClick={() => removeDestinationAccount(account)}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="small-note">
                    No destination accounts have been added.
                  </p>
                )}
              </div>

              <div className="setup-card">
                <div className="setup-icon">◎</div>

                <div>
                  <h3>Live Instagram connection</h3>

                  <p>
                    Destination records are planning records. Actual
                    publishing requires Meta authorisation, an eligible
                    professional account and secure backend token storage.
                  </p>

                  <span className="feature-status">
                    Meta connection setup required
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* PUBLISHING */}
          {activePage === 'publishing' && (
            <section className="section-block">
              <div className="section-heading">
                <div>
                  <span className="eyebrow">
                    INSTAGRAM GRAPH API
                  </span>

                  <h2>Publishing centre</h2>

                  <p>
                    Prepare approved content for an authorised
                    Instagram professional account.
                  </p>
                </div>

                <span className="feature-status">
                  Setup required
                </span>
              </div>

              <div className="publishing-grid">
                <div className="setup-card vertical">
                  <div className="setup-icon">↗</div>

                  <h3>Publishing is not connected yet</h3>

                  <p>
                    Live publishing requires Meta app configuration,
                    an authorised professional account, the correct
                    permissions and a secure backend token flow.
                  </p>

                  <ul>
                    <li>Connect the recipient account</li>
                    <li>Prepare public image URLs</li>
                    <li>Create media containers through the Graph API</li>
                    <li>Publish and record the result</li>
                  </ul>
                </div>

                <div className="panel publish-summary">
                  <h3>Publishing checklist</h3>

                  <div className="check-row">
                    <span>✓</span> Frontend publishing workspace
                  </div>

                  <div className="check-row">
                    <span>✓</span> Multiple destination account records
                  </div>

                  <div className="check-row pending">
                    <span>○</span> Meta Developer app and permissions
                  </div>

                  <div className="check-row pending">
                    <span>○</span> Secure server-side token storage
                  </div>

                  <div className="check-row pending">
                    <span>○</span> Public media hosting and API endpoints
                  </div>

                  <div className="check-row pending">
                    <span>○</span> Live publishing tests
                  </div>
                </div>
              </div>

              <p className="disclaimer">
                The current approval queue is a local draft workflow.
                No post is sent to Instagram from this screen yet.
              </p>
            </section>
          )}

          {/* DOWNLOADS */}
          {activePage === 'downloads' && (
            <section className="section-block">
              <div className="section-heading">
                <div>
                  <span className="eyebrow">
                    YOUR SAVED MEDIA
                  </span>

                  <h2>Downloads</h2>

                  <p>
                    Open a post to download its images. Original posts
                    are available in the library and edited copies in Moderation.
                  </p>
                </div>
              </div>

              <h3>Original images</h3>

              {renderPostCards(posts, 'original')}

              <div className="section-heading compact">
                <div>
                  <h2>Edited images</h2>

                  <p>
                    Images from your edited drafts, grouped by folder.
                  </p>
                </div>
              </div>

              {renderDraftsGroupedByFolder(drafts)}
            </section>
          )}

          {/* SETTINGS */}
          {activePage === 'settings' && (
            <section className="section-block">
              <div className="section-heading">
                <div>
                  <span className="eyebrow">
                    WORKSPACE CONFIGURATION
                  </span>

                  <h2>Settings</h2>

                  <p>
                    Connection information for this InstaVault installation.
                  </p>
                </div>
              </div>

              <div className="settings-card">
                <div><span>Signed-in user</span><strong>{authUser.username || 'User'}</strong></div>
                <div><span>Account role</span><strong>{authUser.role === 'admin' ? 'Administrator' : 'Standard user'}</strong></div>
                <div><span>Security</span><button className="button button-secondary" type="button" onClick={handleLogout}>Sign out</button></div>
                <div><span>Backend API</span><strong>{API_BASE}</strong></div>
                <div><span>Connection status</span><strong className={backendStatus === 'Connected' ? 'good-text' : 'bad-text'}>{backendStatus}</strong></div>
                <div><span>Workspace storage</span><strong>{savingStatus}</strong></div>
                <div><span>Folders</span><strong>{folders.length}</strong></div>
                <div><span>Source accounts</span><strong>{sourceAccounts.length}</strong></div>
                <div><span>Destination accounts</span><strong>{destinationAccounts.length}</strong></div>
                <div><span>Original posts</span><strong>{posts.length}</strong></div>
                <div><span>Edited drafts</span><strong>{drafts.length}</strong></div>
                <div><span>Original images</span><strong>{totalImages}</strong></div>
                <div><span>Scraping provider</span><strong>Apify</strong></div>
                <div><span>Publishing provider</span><strong>Instagram Graph API — not configured</strong></div>
              </div>

              <div className="settings-card" style={{ marginTop: 20, display: 'block' }}>
                <div style={{ marginBottom: 14 }}>
                  <span>APIFY ACCOUNT</span>
                  <strong style={{ display: 'block', marginTop: 6 }}>Choose which Apify account InstaVault uses</strong>
                </div>
                {apifyMessage && (
                  <p role="status" style={{ color: apifyMessageType === 'error' ? '#b42318' : '#16803c', margin: '10px 0' }}>{apifyMessage}</p>
                )}
                {apifyLoading && <p>Loading or updating Apify settings…</p>}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, margin: '12px 0' }}>
                  <button className={apifyStatus?.mode === 'shared' ? 'button button-primary' : 'button button-secondary'} type="button" disabled={apifyLoading || !apifyStatus?.sharedAvailable} onClick={() => changeApifyMode('shared')}>Use shared account</button>
                  <button className={apifyStatus?.mode === 'individual' ? 'button button-primary' : 'button button-secondary'} type="button" disabled={apifyLoading || !apifyStatus?.individualAvailable} onClick={() => changeApifyMode('individual')}>Use my individual account</button>
                  <button className="button button-secondary" type="button" disabled={apifyLoading} onClick={testSelectedApify}>Test selected account</button>
                  <button className="button button-secondary" type="button" disabled={apifyLoading} onClick={loadApifySettings}>Refresh</button>
                </div>
                <p style={{ margin: '8px 0' }}>Current selection: <strong>{apifyStatus?.mode === 'individual' ? 'Individual account' : 'Shared account'}</strong></p>
                <p style={{ margin: '8px 0' }}>Shared account: <strong>{apifyStatus?.sharedAvailable ? (apifyStatus.sharedUsername || 'Configured') : 'Not configured'}</strong></p>
                <p style={{ margin: '8px 0' }}>Your individual account: <strong>{apifyStatus?.individualAvailable ? (apifyStatus.individualUsername || 'Configured') : 'Not configured'}</strong></p>

                {authUser.role === 'admin' && (
                  <div style={{ borderTop: '1px solid #e5e7eb', marginTop: 18, paddingTop: 18 }}>
                    <h3>Administrator — shared Apify account</h3>
                    <p>Save a shared token for users who choose the shared account. The token is verified before it is stored.</p>
                    <input type="password" autoComplete="new-password" value={sharedApifyToken} onChange={(event) => setSharedApifyToken(event.target.value)} placeholder="Paste shared Apify API token" style={{ width: '100%', maxWidth: 520, padding: 12, margin: '8px 0' }} />
                    <button className="button button-primary" type="button" disabled={apifyLoading || !sharedApifyToken.trim()} onClick={saveSharedApifyToken}>Verify and save shared token</button>
                  </div>
                )}

                <div style={{ borderTop: '1px solid #e5e7eb', marginTop: 18, paddingTop: 18 }}>
                  <h3>Your individual Apify account</h3>
                  <p>Optional. Your token is private to your user account and is not shown to other users. Saving it verifies the token first.</p>
                  <input type="password" autoComplete="new-password" value={individualApifyToken} onChange={(event) => setIndividualApifyToken(event.target.value)} placeholder="Paste your personal Apify API token" style={{ width: '100%', maxWidth: 520, padding: 12, margin: '8px 0' }} />
                  <button className="button button-primary" type="button" disabled={apifyLoading || !individualApifyToken.trim()} onClick={saveIndividualApifyToken}>Verify and save my token</button>
                </div>
              </div>

              {authUser.role === 'admin' && (
                <div className="settings-card" style={{ marginTop: 20, display: 'block' }}>
                  <h3>User management</h3>
                  <p>Review registered accounts and enable or disable access. You cannot deactivate your own administrator account.</p>
                  {usersLoading ? <p>Loading users…</p> : (
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 420 }}>
                        <thead><tr><th style={{ textAlign: 'left', padding: 9 }}>Username</th><th style={{ textAlign: 'left', padding: 9 }}>Role</th><th style={{ textAlign: 'left', padding: 9 }}>Status</th><th style={{ textAlign: 'left', padding: 9 }}>Action</th></tr></thead>
                        <tbody>{apifyUsers.map((user) => (
                          <tr key={user.id}>
                            <td style={{ padding: 9 }}>{user.username}</td>
                            <td style={{ padding: 9 }}>{user.role}</td>
                            <td style={{ padding: 9 }}>{user.active ? 'Active' : 'Disabled'}</td>
                            <td style={{ padding: 9 }}>
                              <button className="button button-secondary" type="button" disabled={user.id === authUser.id} onClick={() => setUserActive(user.id, !user.active)}>{user.active ? 'Deactivate' : 'Activate'}</button>
                            </td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              <p className="disclaimer">
                For local development, the default API address is
                http://localhost:5000. Set VITE_API_URL in the frontend
                environment when deploying or accessing the backend
                from another device.
              </p>
            </section>
          )}

          <footer className="app-footer">
            <span>InstaVault</span>
            <span>
              Instagram content workspace · Version 4.0
            </span>
          </footer>
        </div>
      </main>

      {/* EDITED DRAFT EDITOR */}
      {selectedPost && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget &&
              !cropOpen
            ) {
              closePost();
            }
          }}
        >
          <section
            className="review-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Review edited Instagram post"
          >
            <div className="modal-header">
              <div>
                <span className="eyebrow">
                  INDEPENDENT EDITED DRAFT
                </span>

                <h2>
                  @{selectedPost.username || 'instagram-user'}
                </h2>

                <small>
                  Folder: {getFolderName(selectedPost.folderId)}
                </small>

                <small>
                  Source: @{selectedPost.sourceAccountUsername || selectedPost.username}
                </small>

                <small>
                  Destination: @{getDestinationName(
                    getEffectiveDestination(selectedPost)
                  )}
                </small>
              </div>

              <button
                className="icon-button"
                type="button"
                onClick={closePost}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div className="review-layout">
              <div className="review-media">
                {selectedPost.images?.length ? (
                  <img
                    src={getCropImageSource(
                      selectedPost.images[currentImage]
                    )}
                    alt={`Edited post image ${currentImage + 1}`}
                  />
                ) : (
                  <div className="image-placeholder">
                    No image available
                  </div>
                )}

                {selectedPost.images?.length > 1 && (
                  <>
                    <button
                      className="media-arrow left"
                      type="button"
                      onClick={() =>
                        setCurrentImage(
                          (currentImage - 1 + selectedPost.images.length) %
                          selectedPost.images.length
                        )
                      }
                      aria-label="Previous image"
                    >
                      ‹
                    </button>

                    <button
                      className="media-arrow right"
                      type="button"
                      onClick={() =>
                        setCurrentImage(
                          (currentImage + 1) %
                          selectedPost.images.length
                        )
                      }
                      aria-label="Next image"
                    >
                      ›
                    </button>
                  </>
                )}

                <span className="media-counter">
                  {selectedPost.images?.length
                    ? `${currentImage + 1} / ${selectedPost.images.length}`
                    : '0 images'}
                </span>
              </div>

              <div className="review-tools">
                {cropOpen ? (
                  <div className="crop-editor">
                    <div className="tool-heading">
                      <h3>Crop edited image</h3>

                      <button
                        className="text-button"
                        type="button"
                        onClick={() => setCropOpen(false)}
                      >
                        Cancel
                      </button>
                    </div>

                    <div
                      style={{
                        position: 'relative',
                        width: '100%',
                        height: 'min(55vh, 420px)',
                        minHeight: '260px',
                        background: '#17152d',
                        borderRadius: '12px',
                        overflow: 'hidden',
                      }}
                    >
                      <Cropper
                        image={getCropImageSource(
                          selectedPost.images[currentImage]
                        )}
                        crop={crop}
                        zoom={zoom}
                        aspect={aspect}
                        onCropChange={setCrop}
                        onZoomChange={setZoom}
                        onCropComplete={onCropComplete}
                      />
                    </div>

                    <div className="crop-controls">
                      <label className="field">
                        <span>Zoom: {zoom.toFixed(1)}×</span>

                        <input
                          type="range"
                          min="1"
                          max="3"
                          step="0.1"
                          value={zoom}
                          onChange={(event) =>
                            setZoom(Number(event.target.value))
                          }
                        />
                      </label>
                    </div>

                    <div className="crop-aspect-buttons">
                      <button
                        type="button"
                        className={`button ${
                          aspect === originalAspect
                            ? 'button-primary'
                            : 'button-secondary'
                        }`}
                        onClick={() => setAspect(originalAspect)}
                      >
                        Original
                      </button>

                      <button
                        type="button"
                        className={`button ${
                          aspect === 1
                            ? 'button-primary'
                            : 'button-secondary'
                        }`}
                        onClick={() => setAspect(1)}
                      >
                        1:1
                      </button>

                      <button
                        type="button"
                        className={`button ${
                          aspect === 4 / 5
                            ? 'button-primary'
                            : 'button-secondary'
                        }`}
                        onClick={() => setAspect(4 / 5)}
                      >
                        4:5
                      </button>

                      <button
                        type="button"
                        className={`button ${
                          aspect === 9 / 16
                            ? 'button-primary'
                            : 'button-secondary'
                        }`}
                        onClick={() => setAspect(9 / 16)}
                      >
                        9:16
                      </button>
                    </div>

                    <button
                      className="button button-primary full-button"
                      type="button"
                      onClick={applyCrop}
                      disabled={cropping || !croppedAreaPixels}
                    >
                      {cropping
                        ? 'Applying crop…'
                        : 'Apply crop'}
                    </button>

                    <p className="small-note">
                      Only this edited copy changes. The original
                      picture remains in Content Library.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="tool-heading">
                      <h3>Edited carousel images</h3>
                      <span>
                        {selectedPost.images?.length || 0} items
                      </span>
                    </div>

                    <div className="thumbnail-strip">
                      {selectedPost.images?.map((image, index) => (
                        <button
                          className={`thumbnail-button ${
                            currentImage === index ? 'selected' : ''
                          }`}
                          type="button"
                          key={`${selectedPost.id}-${index}`}
                          onClick={() => setCurrentImage(index)}
                        >
                          <img
                            src={getCropImageSource(image)}
                            alt={`Select image ${index + 1}`}
                          />
                        </button>
                      ))}
                    </div>

                    <button
                      className="button button-primary full-button"
                      type="button"
                      onClick={openCropEditor}
                      disabled={!selectedPost.images?.length}
                    >
                      ✂ Crop selected image
                    </button>

                    <button
                      className="button button-danger-outline full-button"
                      type="button"
                      onClick={removeCurrentImage}
                      disabled={
                        (selectedPost.images?.length || 0) <= 1
                      }
                    >
                      Remove selected image
                    </button>

                    <div className="caption-editor">
                      <div className="tool-heading">
                        <h3>Edit caption</h3>
                        <span>
                          {captionDraft.length} characters
                        </span>
                      </div>

                      <textarea
                        value={captionDraft}
                        onChange={(event) =>
                          setCaptionDraft(event.target.value)
                        }
                        rows={6}
                        placeholder="Write or edit the post caption…"
                      />

                      <button
                        className="button button-primary full-button"
                        type="button"
                        onClick={saveCaption}
                      >
                        Save caption changes
                      </button>
                    </div>

                    <div className="field">
                      <span>
                        Destination Instagram account
                      </span>

                      <select
                        value={
                          selectedPost.destinationMode === 'individual'
                            ? selectedPost.destinationAccountId || ''
                            : ''
                        }
                        onChange={(event) =>
                          assignPostDestination(
                            selectedPost.id,
                            event.target.value
                          )
                        }
                      >
                        <option value="">
                          Use folder default destination
                        </option>

                        {destinationAccounts.map((account) => (
                          <option
                            key={account.id}
                            value={account.id}
                          >
                            @{account.username}
                          </option>
                        ))}
                      </select>

                      <small>
                        Choose an account to override the folder
                        default. Choose "Use folder default" to
                        inherit the folder's destination.
                      </small>
                    </div>

                    <div className="modal-button-row">
                      <button
                        className="button button-secondary"
                        type="button"
                        onClick={() => copyCaption(captionDraft)}
                      >
                        Copy caption
                      </button>

                      <button
                        className="button button-secondary"
                        type="button"
                        onClick={() => downloadAllImages(selectedPost)}
                        disabled={downloading}
                      >
                        {downloading
                          ? 'Downloading…'
                          : 'Download edited pictures'}
                      </button>
                    </div>

                    <button
                      className="button button-primary full-button"
                      type="button"
                      onClick={() => {
                        addToQueue(selectedPost.id);
                        closePost();
                      }}
                    >
                      Add edited post to approval queue
                    </button>

                    <p className="small-note">
                      This independent draft is linked to its original
                      post, folder and source. Editing does not change
                      the original.
                    </p>
                  </>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default App;
