import { useState } from 'react';
import { api } from '../api/client';
import { useUi, useWorkspace } from '../context/hooks';
import { dateInputValue, daysAgo, plural } from '../lib/format';
import { navigate } from '../lib/router';

const LIMITS = [25, 50, 100, 200];

/** Fetches a profile's posts through Apify into the chosen folder. */
export default function FetchForm() {
  const { folders, actions, status } = useWorkspace();
  const ui = useUi();
  const today = dateInputValue();

  const [folderId, setFolderId] = useState(
    folders.some((folder) => folder.id === ui.fetchPreset.folderId)
      ? ui.fetchPreset.folderId
      : folders[0]?.id || ''
  );
  const [username, setUsername] = useState(ui.fetchPreset.username);
  const [startDate, setStartDate] = useState(dateInputValue(daysAgo(30)));
  const [endDate, setEndDate] = useState(today);
  const [limit, setLimit] = useState(50);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');

    const folder = folders.find((item) => item.id === folderId);
    const clean = username.trim().replace(/^@/, '');

    if (!folder) return setError('Choose a folder to save the posts in.');
    if (!/^[a-zA-Z0-9._]{1,30}$/.test(clean)) {
      return setError('Enter a valid Instagram username (letters, numbers, dots and underscores).');
    }
    if (!startDate || !endDate) return setError('Choose a start and an end date.');
    if (startDate > endDate) return setError('The start date must be on or before the end date.');

    setLoading(true);

    try {
      const result = await api('/api/posts', {
        method: 'POST',
        body: { username: clean, startDate, endDate, limit },
      });

      const { added, sourceAccountId } = actions.importPosts({
        folderId,
        username: result.username,
        posts: result.posts,
      });

      const skipped = result.posts.length - added;
      const parts = [
        !result.posts.length
          ? `@${result.username} has no posts between those dates.`
          : added
            ? `Added ${plural(added, 'new post')} from @${result.username} to “${folder.name}”.`
            : `Nothing new: ${skipped === 1 ? 'the post' : `all ${skipped} posts`} from @${result.username} in that date range ${skipped === 1 ? 'is' : 'are'} already in “${folder.name}”.`,
        added && skipped ? `${plural(skipped, 'post')} already in the folder ${skipped === 1 ? 'was' : 'were'} left unchanged.` : '',
        result.reachedLimit ? `The ${result.limit}-post limit was reached, so older posts may be missing — raise the limit or shorten the date range.` : '',
      ];
      ui.notify(parts.filter(Boolean).join(' '), added ? 'success' : 'info');

      ui.setFetchPreset({ username: '' });
      setUsername('');

      if (added) {
        ui.setLibraryFilters({ search: '', folderId, sourceId: sourceAccountId });
        navigate('library');
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="fetch-form" onSubmit={submit} noValidate>
      <label className="field">
        <span>Save posts in folder</span>
        <select value={folderId} onChange={(event) => setFolderId(event.target.value)}>
          {folders.map((folder) => (
            <option key={folder.id} value={folder.id}>{folder.name}</option>
          ))}
        </select>
      </label>

      <label className="field">
        <span>Instagram source username</span>
        <div className="input-with-prefix">
          <b>@</b>
          <input
            value={username}
            onChange={(event) => { setUsername(event.target.value); setError(''); }}
            placeholder="username"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck="false"
          />
        </div>
      </label>

      <label className="field">
        <span>Posted from</span>
        <input
          type="date"
          value={startDate}
          max={endDate || today}
          onChange={(event) => setStartDate(event.target.value)}
        />
      </label>

      <label className="field">
        <span>Posted until</span>
        <input
          type="date"
          value={endDate}
          min={startDate}
          max={today}
          onChange={(event) => setEndDate(event.target.value)}
        />
      </label>

      <label className="field">
        <span>Most posts to fetch</span>
        <select value={limit} onChange={(event) => setLimit(Number(event.target.value))}>
          {LIMITS.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>

      <button
        className="button button-primary fetch-button"
        type="submit"
        disabled={loading || status !== 'ready'}
      >
        {loading ? (<><span className="spinner" /> Fetching…</>) : 'Fetch posts'}
      </button>

      {error && <p className="form-error" role="alert">{error}</p>}

      <p className="small-note">
        {loading
          ? 'Apify is collecting the posts. This usually takes one to three minutes — you can keep this page open and wait.'
          : 'The profile must be public. You can fetch several sources into the same folder; a destination account is not required yet.'}
      </p>
    </form>
  );
}
