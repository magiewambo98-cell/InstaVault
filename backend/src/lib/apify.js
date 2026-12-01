const { ApifyClient } = require('apify-client');

/**
 * Thin wrapper around the Apify client so routes stay readable and
 * tests can replace it with a fake.
 */
function createApify(config) {
  async function verify(token) {
    const account = await new ApifyClient({ token }).user().get();
    if (!account) throw new Error('Apify account could not be verified.');
    return { username: account.username || 'Apify user' };
  }

  async function scrapeProfile(token, { username, startDate, limit }) {
    const client = new ApifyClient({ token });

    const run = await client.actor(config.apifyActor).call(
      {
        resultsType: 'posts',
        directUrls: [`https://www.instagram.com/${username}/`],
        resultsLimit: limit,
        onlyPostsNewerThan: startDate,
      },
      { waitSecs: config.scrapeTimeoutSeconds }
    );

    if (run.status !== 'SUCCEEDED') {
      const error = new Error(`Apify run ended with status ${run.status}.`);
      error.runStatus = run.status;
      throw error;
    }

    const { items } = await client.dataset(run.defaultDatasetId).listItems();
    return items;
  }

  return { verify, scrapeProfile };
}

/** Converts one raw Apify item into the shape the frontend stores. */
function normalisePost(post, fallbackUsername) {
  const carousel = Array.isArray(post.images) ? post.images.filter(Boolean) : [];
  const children = Array.isArray(post.childPosts)
    ? post.childPosts.map((child) => child.displayUrl).filter(Boolean)
    : [];

  const images = carousel.length
    ? carousel
    : children.length
      ? children
      : post.displayUrl
        ? [post.displayUrl]
        : [];

  return {
    id: String(post.id || post.shortCode || ''),
    shortCode: post.shortCode || '',
    username: post.ownerUsername || fallbackUsername,
    caption: post.caption || '',
    timestamp: post.timestamp,
    postUrl: post.url || '',
    type: post.type || 'Image',
    isVideo: post.type === 'Video',
    likesCount: Number.isFinite(post.likesCount) ? post.likesCount : null,
    commentsCount: Number.isFinite(post.commentsCount) ? post.commentsCount : null,
    images,
  };
}

module.exports = { createApify, normalisePost };
