const { HttpError } = require('./http');

/** Calls Meta's Instagram API and turns its errors into readable ones. */
function createGraph(config) {
  return async function graph(method, path, params) {
    const url = new URL(`${config.instagramGraphUrl}${path}`);
    const init = { method, signal: AbortSignal.timeout(30000) };

    if (method === 'GET') {
      Object.entries(params).forEach(([key, value]) =>
        url.searchParams.set(key, value)
      );
    } else {
      init.body = new URLSearchParams(params);
    }

    let response;
    try {
      response = await fetch(url, init);
    } catch {
      throw new HttpError(502, 'Could not reach Instagram. Try again shortly.');
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) {
      throw new HttpError(
        502,
        `Instagram refused the request: ${
          data.error?.error_user_msg ||
          data.error?.message ||
          `status ${response.status}`
        }`
      );
    }
    return data;
  };
}

const MEDIA_FIELDS =
  'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,' +
  'children{media_type,media_url,thumbnail_url}';

/** Converts one Instagram API media object into InstaVault's post shape. */
function normaliseMedia(media, username) {
  // Videos have no downloadable image; use their cover when there is one.
  const picture = (item) =>
    item.media_type === 'VIDEO'
      ? item.thumbnail_url
      : item.media_url || item.thumbnail_url;

  const images = (
    media.media_type === 'CAROUSEL_ALBUM'
      ? (media.children?.data || []).map(picture)
      : [picture(media)]
  ).filter(Boolean);

  return {
    id: String(media.id),
    shortCode: (media.permalink || '').split('/').filter(Boolean).pop() || '',
    username,
    caption: media.caption || '',
    timestamp: media.timestamp,
    postUrl: media.permalink || '',
    type: media.media_type,
    isVideo: media.media_type === 'VIDEO',
    likesCount: null,
    commentsCount: null,
    images,
  };
}

module.exports = { createGraph, MEDIA_FIELDS, normaliseMedia };
