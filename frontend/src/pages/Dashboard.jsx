import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { EmptyState } from '../components/common';
import FetchForm from '../components/FetchForm';
import PostGrid from '../components/PostGrid';
import { useWorkspace } from '../context/hooks';
import { usePostActions } from '../context/usePostActions';
import { navigate } from '../lib/router';

export default function Dashboard() {
  const { folders, posts, queue, approved, review, status } = useWorkspace();
  const post = usePostActions();
  const [apifyReady, setApifyReady] = useState(true);

  // Warn up front if fetching cannot work yet.
  useEffect(() => {
    let cancelled = false;
    api('/api/apify/status')
      .then((result) => { if (!cancelled) setApifyReady(result.selectedAvailable); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const stats = [
    { label: 'Folders', value: folders.length, symbol: '▰', tone: 'purple', page: 'folders' },
    { label: 'Original posts', value: posts.length, symbol: '▣', tone: 'blue', page: 'library' },
    { label: 'Drafts in moderation', value: review.length, symbol: '◉', tone: 'purple', page: 'moderation' },
    { label: 'Awaiting approval', value: queue.length, symbol: '◷', tone: 'amber', page: 'queue' },
    { label: 'Ready to publish', value: approved.length, symbol: '✓', tone: 'green', page: 'publishing' },
  ];

  return (
    <>
      <section className="hero-panel">
        <div className="hero-copy">
          <span className="hero-kicker">YOUR CONTENT, UNDER CONTROL</span>
          <h2>Collect. Curate. Prepare to publish.</h2>
          <p>
            Bring Instagram posts into organised folders, review every
            image, refine captions and prepare content for publishing.
          </p>
          <button
            className="button button-light"
            type="button"
            onClick={() => navigate('folders')}
          >
            Manage folders →
          </button>
        </div>

        <div className="hero-art" aria-hidden="true">
          <div className="hero-orbit orbit-one" />
          <div className="hero-orbit orbit-two" />
          <div className="hero-tile">◎<small>CONTENT</small></div>
        </div>
      </section>

      <section className="stats-grid">
        {stats.map((stat) => (
          <button
            className="stat-card"
            type="button"
            key={stat.label}
            onClick={() => navigate(stat.page)}
          >
            <span className={`stat-symbol ${stat.tone}`} aria-hidden="true">{stat.symbol}</span>
            <strong>{stat.value}</strong>
            <span>{stat.label}</span>
          </button>
        ))}
      </section>

      <section className="panel fetch-panel">
        <div className="section-heading">
          <div>
            <span className="eyebrow">ADD CONTENT</span>
            <h2>Bring in Instagram posts</h2>
            <p>Scrape a public profile, read a connected account for free, or upload images yourself.</p>
          </div>
          <span className="panel-icon" aria-hidden="true">⌕</span>
        </div>

        {folders.length ? (
          <FetchForm apifyReady={apifyReady} />
        ) : (
          <EmptyState
            title={status === 'ready' ? 'Create your first folder' : 'Loading…'}
            action={status === 'ready' && (
              <button
                className="button button-primary"
                type="button"
                onClick={() => navigate('folders')}
              >
                + Create folder
              </button>
            )}
          >
            {status === 'ready' && 'Posts are fetched into folders, so you need one before you start.'}
          </EmptyState>
        )}
      </section>

      <section className="section-block">
        <div className="section-heading compact">
          <div>
            <h2>Recently fetched</h2>
            <p>Your latest imported original content.</p>
          </div>
          <button className="text-button" type="button" onClick={() => navigate('library')}>
            View library →
          </button>
        </div>

        <PostGrid
          items={posts.slice(0, 3)}
          footer={(item, draft) => (
            <div className="post-card-actions">
              <button
                className="button button-secondary"
                type="button"
                onClick={() => post.editOriginal(item)}
              >
                {draft ? 'Open draft' : 'Create draft'}
              </button>
            </div>
          )}
        />
      </section>
    </>
  );
}
