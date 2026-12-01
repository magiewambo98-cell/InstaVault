import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { PageHeading } from '../components/common';
import { formatDateTime, roleLabel } from '../lib/format';
import { navigate } from '../lib/router';
import AdminCard from './settings/Admin';

/** Administrator dashboard: the whole installation at a glance. */
export default function Admin() {
  const [overview, setOverview] = useState(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api('/api/admin/overview')
      .then((result) => { if (!cancelled) setOverview(result); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [version]);

  const totals = overview?.totals;
  const tiles = totals && [
    { label: 'People', value: totals.people, symbol: '◎', tone: 'purple', hint: `${totals.administrators} admin · ${totals.managers} manager` },
    { label: 'Awaiting approval', value: totals.pending, symbol: '◷', tone: 'amber', hint: totals.pending ? 'Approve them below' : 'Nobody waiting' },
    { label: 'Open tasks', value: totals.openTasks, symbol: '☑', tone: 'blue', hint: totals.overdueTasks ? `${totals.overdueTasks} overdue` : 'None overdue' },
    { label: 'Original posts', value: totals.posts, symbol: '▣', tone: 'blue', hint: `${totals.drafts} drafts` },
    { label: 'Published', value: totals.published, symbol: '✓', tone: 'green', hint: 'Across everyone' },
  ];

  return (
    <section className="section-block">
      <PageHeading
        eyebrow="ADMINISTRATION"
        title="Admin dashboard"
        aside={
          <button className="button button-secondary" type="button" onClick={() => navigate('tasks')}>
            Open team tasks
          </button>
        }
      >
        Who is on the team, what they are working on, and who may sign up.
        Only administrators can open this page.
      </PageHeading>

      {tiles ? (
        <div className="stats-grid">
          {tiles.map((tile) => (
            <div className="stat-card" key={tile.label}>
              <span className={`stat-symbol ${tile.tone}`} aria-hidden="true">{tile.symbol}</span>
              <strong>{tile.value}</strong>
              <span>{tile.label} · {tile.hint}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="notice notice-info">Loading the overview…</div>
      )}

      {overview && (
        <div className="panel">
          <h3 className="panel-title">Activity by person</h3>
          <p className="panel-subtitle">
            Counts from each private workspace. You can see how much is
            there, not the content itself.
          </p>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Role</th>
                  <th>Folders</th>
                  <th>Posts</th>
                  <th>Drafts</th>
                  <th>In queue</th>
                  <th>Published</th>
                  <th>Open tasks</th>
                  <th>Last saved work</th>
                </tr>
              </thead>
              <tbody>
                {overview.people.map((person) => (
                  <tr key={person.id}>
                    <td>
                      <strong>{person.name}</strong>
                      <small>{person.email || person.legacyUsername}</small>
                    </td>
                    <td>{roleLabel(person.role)}</td>
                    <td>{person.stats.folders}</td>
                    <td>{person.stats.posts}</td>
                    <td>{person.stats.drafts}</td>
                    <td>{person.stats.queued}</td>
                    <td>{person.stats.published}</td>
                    <td>{person.stats.openTasks}</td>
                    <td>{formatDateTime(person.stats.lastSavedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AdminCard onChange={() => setVersion((current) => current + 1)} />

      <p className="small-note">
        The shared Apify token is under Settings → Apify account.
      </p>
    </section>
  );
}
