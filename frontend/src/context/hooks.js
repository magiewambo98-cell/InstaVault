import { createContext, useContext } from 'react';

export const AuthContext = createContext(null);
export const WorkspaceContext = createContext(null);
export const UiContext = createContext(null);

/** Signed-in user and sign-in / sign-out actions. */
export const useAuth = () => useContext(AuthContext);

/** Folders, posts, drafts and every action that changes them. */
export const useWorkspace = () => useContext(WorkspaceContext);

/** Toasts, confirmation dialogs, the editor and cross-page filters. */
export const useUi = () => useContext(UiContext);
