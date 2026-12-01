import { useCallback, useMemo, useRef, useState } from 'react';
import Dialog from '../components/Dialog';
import Toasts from '../components/Toasts';
import { UiContext } from './hooks';

const EMPTY_FILTERS = { search: '', folderId: 'all', sourceId: 'all' };

/**
 * App-wide interface state: toast messages, confirm/prompt dialogs
 * (replacing window.confirm and window.prompt), which post is open in
 * the editor, and values pages hand to each other.
 */
export default function UiProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null);
  const [editor, setEditor] = useState(null);
  const [libraryFilters, setLibraryFilters] = useState(EMPTY_FILTERS);
  const [fetchPreset, setFetchPreset] = useState({ folderId: '', username: '' });
  const nextToast = useRef(1);
  const resolveDialog = useRef(null);

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback((text, type = 'info') => {
    const id = nextToast.current++;
    setToasts((current) => [...current.slice(-3), { id, text, type }]);
    window.setTimeout(() => dismiss(id), type === 'error' ? 8000 : 4000);
  }, [dismiss]);

  /** Resolves true/false. `details` is an optional list of lines. */
  const confirm = useCallback(
    (options) =>
      new Promise((resolve) => {
        resolveDialog.current = resolve;
        setDialog({ kind: 'confirm', ...options });
      }),
    []
  );

  /** Resolves the entered text, or null when cancelled. */
  const prompt = useCallback(
    (options) =>
      new Promise((resolve) => {
        resolveDialog.current = resolve;
        setDialog({ kind: 'prompt', ...options });
      }),
    []
  );

  const closeDialog = useCallback((result) => {
    resolveDialog.current?.(result);
    resolveDialog.current = null;
    setDialog(null);
  }, []);

  const value = useMemo(() => ({
    notify,
    confirm,
    prompt,

    editor,
    openDraft: (id) => setEditor({ kind: 'draft', id }),
    openOriginal: (id) => setEditor({ kind: 'post', id }),
    closeEditor: () => setEditor(null),

    libraryFilters,
    setLibraryFilters: (changes) =>
      setLibraryFilters((current) => ({ ...current, ...changes })),
    resetLibraryFilters: () => setLibraryFilters(EMPTY_FILTERS),

    fetchPreset,
    setFetchPreset: (changes) =>
      setFetchPreset((current) => ({ ...current, ...changes })),
  }), [notify, confirm, prompt, editor, libraryFilters, fetchPreset]);

  return (
    <UiContext.Provider value={value}>
      {children}
      <Toasts toasts={toasts} onDismiss={dismiss} />
      {dialog && <Dialog key={dialog.title} {...dialog} onClose={closeDialog} />}
    </UiContext.Provider>
  );
}
