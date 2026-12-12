import { useEffect, useState } from 'react';
import { Activity, BookOpen, ChevronDown, ChevronRight, Database, FlaskConical, Globe2, KeyRound, Link2, ScanLine, Settings2, ShieldCheck, Users } from 'lucide-react';
import type { User } from '../shared/contracts';
import { api, setCsrf } from './api';
import { ErrorBox, Loading, PageTitle } from './ui';
import Overview from './pages/Overview';
import { Connections, Sources } from './pages/Connections';
import Events from './pages/Events';
import Keys from './pages/Keys';
import TestEvents from './pages/TestEvents';
import Guide from './pages/Guide';
import { Account, AuditLog, System, UserManagement } from './pages/Settings';
import MetaAssets from './pages/MetaAssets';
import LinkedInAssets from './pages/LinkedInAssets';
import GoogleAssets from './pages/GoogleAssets';
import GoogleGuide from './pages/GoogleGuide';
import './styles.css';
import type { ConversionPage, ConversionView } from './Navigation';

export default function ConversionWorkspace({ view, navigate, onLogout }: { view: ConversionView; navigate: (view: ConversionView) => void; onLogout: () => void }) {
  const [user, setUser] = useState<User | null>(null), [error, setError] = useState('');
  const page = view.slice('conversions-'.length) as ConversionPage;
  useEffect(() => { let active = true; api<{ user: User; csrf: string }>('auth/session').then(s => { if (active) { setCsrf(s.csrf); setUser(s.user); } }).catch(e => { if (active) setError(e.message); }); return () => { active = false; }; }, []);
  const go = (next: string) => navigate(`conversions-${next}` as ConversionView);
  if (error) return <div className="conversion-workspace"><ErrorBox message={error} /></div>;
  if (!user) return <div className="conversion-workspace"><Loading /></div>;
  const writable = user.role !== 'viewer';
  return <div className="conversion-workspace" lang="tr">
    {page === 'overview' ? <Overview navigate={go} />
      : page === 'sources' ? <Sources writable={writable} />
      : page === 'connections' ? <Connections writable={writable} />
      : page === 'events' || page === 'failed' ? <Events key={page} writable={writable} initialStatus={page === 'failed' ? 'failed' : 'all'} />
      : page === 'test' ? <TestEvents writable={writable} navigate={go} />
      : page === 'keys' ? <Keys writable={writable} />
      : page === 'meta-keys' || page === 'meta-pixels' ? <MetaAssets key={page} kind={page === 'meta-keys' ? 'keys' : 'pixels'} writable={writable} />
      : page === 'linkedin-keys' || page === 'linkedin-conversions' ? <LinkedInAssets key={page} kind={page === 'linkedin-keys' ? 'keys' : 'conversions'} writable={writable} />
      : page === 'google-keys' || page === 'google-conversions' ? <GoogleAssets key={page} kind={page === 'google-keys' ? 'keys' : 'conversions'} writable={writable} />
      : page === 'google-guide' ? <GoogleGuide />
      : page === 'guide' ? <Guide />
      : page === 'users' ? user.role === 'owner' ? <UserManagement /> : <ErrorBox message="Only the workspace owner can manage users." />
      : page === 'audit' ? <AuditLog />
      : page === 'account' ? user.id === 'workspace-owner' ? <PageTitle eyebrow="OMNIDOCK / ACCOUNT" title={user.name} description="Workspace owner. Use the sign-in screen’s password reset to update your owner password." /> : <Account user={user} onLogout={onLogout} />
      : <System />}
  </div>;
}
