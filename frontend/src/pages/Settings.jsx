import { API_BASE } from '../api/client';
import { PageHeading } from '../components/common';
import { useAuth, useWorkspace } from '../context/hooks';
import AdminCard from './settings/Admin';
import ApifyCard from './settings/Apify';
import { PasswordCard, ProfileCard } from './settings/Profile';

export default function Settings({ backendOnline }) {
  const { isAdmin } = useAuth();
  const { folders, posts, drafts, sourceAccounts, destinationAccounts } = useWorkspace();

  const images = posts.reduce((sum, item) => sum + (item.images?.length || 0), 0);

  const facts = [
    ['Server address', API_BASE],
    ['Server status', backendOnline ? 'Connected' : 'Unreachable', backendOnline ? 'good-text' : 'bad-text'],
    ['App version', __APP_VERSION__],
    ['Folders', folders.length],
    ['Source accounts', sourceAccounts.length],
    ['Destination accounts', destinationAccounts.length],
    ['Original posts', posts.length],
    ['Original images', images],
    ['Drafts', drafts.length],
  ];

  return (
    <section className="section-block">
      <PageHeading eyebrow="ACCOUNT AND CONFIGURATION" title="Settings">
        Your sign-in details, the Apify account used for fetching
        {isAdmin ? ', and who can use this InstaVault installation.' : '.'}
      </PageHeading>

      <ProfileCard />
      <PasswordCard />
      <ApifyCard />
      {isAdmin && <AdminCard />}

      <div className="panel">
        <h3 className="panel-title">This workspace</h3>
        <dl className="settings-card">
          {facts.map(([label, value, tone]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className={tone}>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
