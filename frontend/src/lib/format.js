export const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : 'Date unavailable';

export const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Never';

export const plural = (count, word, many = `${word}s`) =>
  `${count} ${count === 1 ? word : many}`;

export function initials(name = '') {
  const parts = name.trim().split(/[\s._@-]+/).filter(Boolean);
  return ((parts[0]?.[0] || 'I') + (parts[1]?.[0] || '')).toUpperCase();
}

/** yyyy-mm-dd for <input type="date">, in the user's own time zone. */
export function dateInputValue(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export const daysAgo = (days) => new Date(Date.now() - days * 86400000);

export const safeFileName = (value) =>
  String(value || 'instavault')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'instavault';

const ROLE_LABELS = { admin: 'Administrator', manager: 'Manager', user: 'Member' };

export const roleLabel = (role) => ROLE_LABELS[role] || 'Member';
