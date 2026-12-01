import { api } from '../api/client';
import * as ws from './workspace';

const SAVE_DELAY = 800;
const RETRY_DELAY = 5000;

/**
 * Loads the signed-in user's workspace and keeps it saved.
 *
 * Saving rules:
 *  - nothing is saved until the workspace has loaded successfully, so a
 *    failed load can never overwrite the server copy with an empty one
 *  - changes are saved 0.8 s after the last edit and when the tab closes
 *  - every save states the revision it was based on; if another tab or
 *    device saved first, the latest version is loaded instead of being
 *    overwritten
 */
export class WorkspaceStore {
  #state = {
    data: ws.emptyWorkspace(),
    status: 'loading', // loading | ready | error
    saveState: 'saved', // saved | pending | saving | error
  };
  #listeners = new Set();
  #revision = 0;
  #savedJson = '';
  #loaded = false;
  #timer = null;
  #saving = null;
  #disposed = false;
  #onConflict;

  constructor({ onConflict } = {}) {
    this.#onConflict = onConflict;
  }

  subscribe = (listener) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getState = () => this.#state;

  /** Latest workspace, for code that runs outside rendering. */
  get data() {
    return this.#state.data;
  }

  #set(patch) {
    if (this.#disposed) return;
    this.#state = { ...this.#state, ...patch };
    this.#listeners.forEach((listener) => listener());
  }

  #schedule(delay) {
    window.clearTimeout(this.#timer);
    this.#timer = window.setTimeout(() => this.save(), delay);
  }

  load = async () => {
    window.clearTimeout(this.#timer);
    this.#loaded = false;
    this.#set({ status: 'loading' });

    try {
      const result = await api('/api/workspace');
      const data = ws.upgradeWorkspace(result.workspace);
      const upToDate = result.workspace?.version === ws.WORKSPACE_VERSION;

      this.#revision = result.revision || 0;
      // Older workspaces are saved once in the new format.
      this.#savedJson = upToDate ? JSON.stringify(data) : '';
      this.#loaded = true;
      this.#set({ data, status: 'ready', saveState: 'saved' });

      if (!upToDate && JSON.stringify(data) !== JSON.stringify(ws.emptyWorkspace())) {
        this.save();
      }
    } catch (error) {
      if (error.status !== 401) this.#set({ status: 'error' });
    }
  };

  /** Applies a pure change from lib/workspace and schedules a save. */
  apply = (change) => {
    if (!this.#loaded) return;
    const data = change(this.#state.data);
    if (data === this.#state.data) return;

    this.#set({ data, saveState: 'pending' });
    this.#schedule(SAVE_DELAY);
  };

  hasUnsavedChanges() {
    return this.#loaded && JSON.stringify(this.#state.data) !== this.#savedJson;
  }

  #payload() {
    return { workspace: this.#state.data, baseRevision: this.#revision };
  }

  /**
   * Saves now. Safe to call repeatedly; used by the timer and before
   * sign-out. Resolves to true when nothing is left unsaved.
   */
  save = async () => {
    window.clearTimeout(this.#timer);
    if (!this.#loaded) return true;

    // Let a save that is already running finish, then look again.
    if (this.#saving) await this.#saving.catch(() => {});
    if (!this.hasUnsavedChanges()) {
      this.#set({ saveState: 'saved' });
      return true;
    }

    const json = JSON.stringify(this.#state.data);
    this.#set({ saveState: 'saving' });
    this.#saving = api('/api/workspace', { method: 'PUT', body: this.#payload() });

    try {
      const result = await this.#saving;
      this.#saving = null;
      this.#revision = result.revision;
      this.#savedJson = json;

      if (this.hasUnsavedChanges()) this.#schedule(SAVE_DELAY);
      else this.#set({ saveState: 'saved' });
      return true;
    } catch (error) {
      this.#saving = null;
      if (error.status === 401) return true;

      if (error.status === 409) {
        this.#onConflict?.();
        await this.load();
        return true;
      }

      this.#set({ saveState: 'error' });
      this.#schedule(RETRY_DELAY);
      return false;
    }
  };

  /** Last-chance save while the tab is closing. */
  saveOnExit = () => {
    if (!this.hasUnsavedChanges()) return;
    api('/api/workspace', {
      method: 'PUT',
      keepalive: true,
      body: this.#payload(),
    }).catch(() => {});
  };

  /** Called when the provider mounts (twice in React StrictMode). */
  start() {
    this.#disposed = false;
    return this.load();
  }

  dispose() {
    this.#disposed = true;
    window.clearTimeout(this.#timer);
  }
}
