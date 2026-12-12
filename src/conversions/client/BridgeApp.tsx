import { useState } from 'react';
import ConversionWorkspace from './Workspace';
import { ConversionNavigation, isConversionView, type ConversionView } from './Navigation';
import { ErrorBox } from './ui';
export default function BridgeApp() {
  const requested = 'conversions-' + (new URLSearchParams(location.search).get('section') || 'overview');
  const [view, setView] = useState<ConversionView>(isConversionView(requested) ? requested : 'conversions-overview');
  const [error, setError] = useState('');
  return <div className="app-shell"><aside className="sidebar"><div className="brand-row"><strong>OmniDock</strong></div><ConversionNavigation view={view} onNavigate={setView} /></aside><main className="workspace"><ErrorBox message={error} /><ConversionWorkspace view={view} navigate={setView} onLogout={()=>setError('Manage your session in the parent workspace.')} /></main></div>;
}
