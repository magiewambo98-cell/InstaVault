/** `roles` limits a page to those roles; without it everyone sees it. */
export const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: '▦' },
  { id: 'folders', label: 'Folders', icon: '▰' },
  { id: 'library', label: 'Content Library', icon: '▣' },
  { id: 'moderation', label: 'Moderation', icon: '◉' },
  { id: 'queue', label: 'Approval Queue', icon: '◷' },
  { id: 'publishing', label: 'Publishing', icon: '↗' },
  { id: 'tasks', label: 'Tasks', icon: '☑' },
  { id: 'accounts', label: 'Instagram Accounts', icon: '◎' },
  { id: 'downloads', label: 'Downloads', icon: '↓' },
  { id: 'settings', label: 'Settings', icon: '⚙' },
  { id: 'admin', label: 'Admin', icon: '♛', roles: ['admin'] },
];

export const pagesFor = (role) =>
  NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(role));

export const DEFAULT_PAGE = 'dashboard';
