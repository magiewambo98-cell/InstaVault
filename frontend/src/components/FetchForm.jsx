import { useState } from 'react';
import { api } from '../api/client';
import { useUi, useWorkspace } from '../context/hooks';
import { useInstagram } from '../context/useInstagram';
import { dateInputValue, daysAgo, plural } from '../lib/format';
import { uploadImage } from '../lib/images';
import { navigate } from '../lib/router';

const LIMITS = [25, 50, 100, 200];
const MAX_FILES = 20;
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const USERNAME = /^[a-zA-Z0-9._]{1,30}$/;

const SOURCES = [
  { id: 'apify', label: 'Apify scraper', note: 'Any public profile · uses Apify credit' },
  { id: 'instagram', label: 'Instagram API', note: 'Free · connected accounts' },
  { id: 'manual', label: 'Upload', note: 'Free · add images yourself' },
];

/**
 * Brings posts into a folder from one of three sources:
 *  - Apify: scrapes any public profile (needs an Apify token)
 *  - Instagram API: reads posts through a connected account's token
 *  - Upload: the person adds images and a caption by hand
 */
export default function FetchForm({ apifyReady }) {
  const { folders, actions, status } = useWorkspace();
  const ui = useUi();
  const instagram = useInstagram();
  const today = dateInputValue();

  const [chosen, setChosen] = useState(null);
  const [folderId, setFolderId] = useState(
    folders.some((folder) => folder.id === ui.fetchPreset.folderId)
      ? ui.fetchPreset.folderId
      : folders[0]?.id || ''
  );
  const [username, setUsername] = useState(ui.fetchPreset.username);
  const [startDate, setStartDate] = useState(dateInputValue(daysAgo(30)));
  const [endDate, setEndDate] = useState(today);
  const [limit, setLimit] = useState(50);
  const [connectionId, setConnectionId] = useState('');
  const [files, setFiles] = useState([]);
  const [caption, setCaption] = useState('');
  const [postedOn, setPostedOn] = useState(today);
  const [progress, setProgress] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Until the person picks, start on a source that can actually work.
  const source =
    chosen ||
    (apifyReady ? 'apify' : instagram.connections.length ? 'instagram' : 'manual');

  const connection =
    instagram.connections.find((item) => item.destinationId === connectionId) ||
    instagram.connections[0];

  const folder = folders.find((item) => item.id === folderId);
  const cleanUsername = username.trim().replace(/^@/, '');

  /** Adds fetched posts to the folder and reports what happened. */
  const finish = (result) => {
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
  };

  const fetchPosts = () => {
    if (startDate > endDate) throw new Error('The start date must be on or before the end date.');

    if (source === 'apify') {
      if (!USERNAME.test(cleanUsername)) {
        throw new Error('Enter a valid Instagram username (letters, numbers, dots and underscores).');
      }
      return api('/api/posts', {
        method: 'POST',
        body: { username: cleanUsername, startDate, endDate, limit },
      });
    }

    if (!connection) throw new Error('Connect an Instagram account first.');
    if (cleanUsername && !USERNAME.test(cleanUsername)) {
      throw new Error('Enter a valid Instagram username, or leave it empty.');
    }
    return api('/api/instagram/fetch', {
      method: 'POST',
      body: {
        destinationId: connection.destinationId,
        username: instagram.canReadOtherAccounts ? cleanUsername : '',
        startDate,
        endDate,
        limit,
      },
    });
  };

  const uploadPost = async () => {
    if (!USERNAME.test(cleanUsername)) {
      throw new Error('Enter the Instagram username this content comes from.');
    }
    if (!files.length) throw new Error('Choose at least one image.');

    const images = [];
    for (const [index, file] of files.entries()) {
      setProgress(`Uploading image ${index + 1} of ${files.length}…`);
      images.push(await uploadImage(file));
    }

    const id = `upload-${Date.now()}`;
    return {
      username: cleanUsername,
      limit: 1,
      reachedLimit: false,
      posts: [{
        id,
        shortCode: '',
        username: cleanUsername,
        caption,
        timestamp: new Date(`${postedOn || today}T12:00:00`).toISOString(),
        postUrl: '',
        type: images.length > 1 ? 'Sidecar' : 'Image',
        isVideo: false,
        uploaded: true,
        images,
      }],
    };
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (!folder) return setError('Choose a folder to save the posts in.');

    setLoading(true);
    try {
      finish(await (source === 'manual' ? uploadPost() : fetchPosts()));
      if (source === 'manual') {
        setFiles([]);
        setCaption('');
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setLoading(false);
      setProgress('');
    }
    return undefined;
  };

  const chooseFiles = (event) => {
    const picked = [...event.target.files];
    event.target.value = '';
    setError('');

    const usable = picked.filter(
      (file) => /^image\/(jpeg|png|webp)$/.test(file.type) && file.size <= MAX_FILE_BYTES
    );
    if (usable.length < picked.length) {
      setError('Some files were skipped: use JPEG, PNG or WebP images up to 15 MB each.');
    }
    setFiles((current) => [...current, ...usable].slice(0, MAX_FILES));
  };

  const folderField = (
    <label className="field">
      <span>Save in folder</span>
      <select value={folderId} onChange={(event) => setFolderId(event.target.value)}>
        {folders.map((item) => (
          <option key={item.id} value={item.id}>{item.name}</option>
        ))}
      </select>
    </label>
  );

  const usernameField = (label, placeholder = 'username') => (
    <label className="field">
      <span>{label}</span>
      <div className="input-with-prefix">
        <b>@</b>
        <input
          value={username}
          onChange={(event) => { setUsername(event.target.value); setError(''); }}
          placeholder={placeholder}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck="false"
        />
      </div>
    </label>
  );

  const rangeFields = (
    <>
      <label className="field">
        <span>Posted from</span>
        <input
          type="date"
          value={startDate}
          max={endDate || today}
          onChange={(event) => setStartDate(event.target.value)}
          required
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
          required
        />
      </label>
      <label className="field">
        <span>Most posts to fetch</span>
        <select value={limit} onChange={(event) => setLimit(Number(event.target.value))}>
          {LIMITS.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
    </>
  );

  const blocked =
    (source === 'apify' && !apifyReady) ||
    (source === 'instagram' && !instagram.loading && !connection);

  return (
    <form onSubmit={submit} noValidate>
      <div className="source-tabs" role="tablist" aria-label="Where to get posts from">
        {SOURCES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={source === item.id}
            className={`source-tab ${source === item.id ? 'selected' : ''}`}
            onClick={() => { setChosen(item.id); setError(''); }}
          >
            <strong>{item.label}</strong>
            <small>{item.note}</small>
          </button>
        ))}
      </div>

      {source === 'apify' && !apifyReady && (
        <div className="notice notice-info">
          <span>
            No Apify token is saved, so the scraper cannot run. Add one in
            Settings (Apify has a free plan), or use one of the two free
            options above.
          </span>
          <button className="text-button" type="button" onClick={() => navigate('settings')}>
            Open Settings
          </button>
        </div>
      )}

      {source === 'instagram' && !instagram.loading && !connection && (
        <div className="notice notice-info">
          <span>
            Connect one of your Instagram accounts with an access token
            first. Instagram's own API is free; it reads the connected
            account's posts.
          </span>
          <button className="text-button" type="button" onClick={() => navigate('accounts')}>
            Connect an account
          </button>
        </div>
      )}

      <div className="fetch-form">
        {folderField}

        {source === 'apify' && (
          <>
            {usernameField('Instagram source username')}
            {rangeFields}
          </>
        )}

        {source === 'instagram' && connection && (
          <>
            <label className="field">
              <span>Read with account</span>
              <select
                value={connection.destinationId}
                onChange={(event) => setConnectionId(event.target.value)}
              >
                {instagram.connections.map((item) => (
                  <option key={item.destinationId} value={item.destinationId}>
                    @{item.username}
                  </option>
                ))}
              </select>
            </label>
            {instagram.canReadOtherAccounts &&
              usernameField('Other account (optional)', `empty = @${connection.username}`)}
            {rangeFields}
          </>
        )}

        {source === 'manual' && (
          <>
            {usernameField('Content from account')}
            <label className="field">
              <span>Originally posted on</span>
              <input
                type="date"
                value={postedOn}
                max={today}
                onChange={(event) => setPostedOn(event.target.value)}
              />
            </label>

            <label className="field wide">
              <span>Caption</span>
              <textarea
                value={caption}
                onChange={(event) => setCaption(event.target.value)}
                placeholder="Paste or write the caption (optional)"
                rows={3}
              />
            </label>

            <div className="field wide">
              <span>Images ({files.length} of up to {MAX_FILES}, in carousel order)</span>
              <div className="file-list">
                {files.map((file, index) => (
                  <span className="chip" key={`${file.name}-${index}`}>
                    {index + 1}. {file.name}
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => setFiles(files.filter((_, current) => current !== index))}
                    >
                      ×
                    </button>
                  </span>
                ))}
                {files.length < MAX_FILES && (
                  <label className="button button-secondary file-button">
                    + Choose images
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      onChange={chooseFiles}
                    />
                  </label>
                )}
              </div>
            </div>
          </>
        )}

        <button
          className="button button-primary fetch-button"
          type="submit"
          disabled={loading || blocked || status !== 'ready'}
        >
          {loading
            ? (<><span className="spinner" /> {source === 'manual' ? 'Uploading…' : 'Fetching…'}</>)
            : source === 'manual' ? 'Add post' : 'Fetch posts'}
        </button>

        {error && <p className="form-error" role="alert">{error}</p>}

        <p className="small-note">
          {loading && source === 'apify' && 'Apify is collecting the posts. This usually takes one to three minutes — keep this page open.'}
          {loading && source !== 'apify' && (progress || 'Reading posts from Instagram…')}
          {!loading && source === 'apify' && 'The profile must be public. You can fetch several sources into the same folder.'}
          {!loading && source === 'instagram' && (instagram.canReadOtherAccounts
            ? 'Reads the connected account, or any other public Business or Creator account, through Instagram\'s official API.'
            : 'Reads the connected account\'s own posts through Instagram\'s official API. Reading other accounts needs a Facebook Login token (see docs/FETCHING.md).')}
          {!loading && source === 'manual' && 'Adds one post made of the images you choose. It then works like any fetched post: create a draft, crop, approve and publish.'}
        </p>
      </div>
    </form>
  );
}
