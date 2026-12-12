import { useEffect, useState } from 'react';
import { Activity, BookOpen, ChevronDown, ChevronRight, Database, FlaskConical, Globe2, KeyRound, Link2, ScanLine, Settings2, ShieldCheck, Users } from 'lucide-react';
export const conversionGroups = [
  { label: 'Conversions', icon: Activity, items: [['overview', 'Overview'], ['sources', 'Data sources'], ['connections', 'Platform connections'], ['events', 'Event records'], ['test', 'Test events'], ['failed', 'Failed deliveries']] },
  { label: 'Meta', icon: ScanLine, items: [['meta-keys', 'Keys'], ['meta-pixels', 'Pixels']] },
  { label: 'LinkedIn', icon: Link2, items: [['linkedin-keys', 'Keys'], ['linkedin-conversions', 'Conversions']] },
  { label: 'Google Ads', icon: Globe2, items: [['google-keys', 'Keys'], ['google-conversions', 'Conversions'], ['google-guide', 'API guide']] },
  { label: 'Developer & access', icon: ShieldCheck, items: [['keys', 'API keys'], ['guide', 'Integration guide'], ['users', 'Workspace users'], ['audit', 'Conversion audit'], ['account', 'My account'], ['system', 'System status']] },
] as const;
export type ConversionPage = typeof conversionGroups[number]['items'][number][0];
export type ConversionView = `conversions-${ConversionPage}`;
export const isConversionView = (view: string): view is ConversionView => view.startsWith('conversions-') && conversionGroups.some(g => g.items.some(i => `conversions-${i[0]}` === view));
export const conversionTitle = (view: ConversionView) => conversionGroups.flatMap(g => [...g.items]).find(i => `conversions-${i[0]}` === view)?.[1] || 'Conversions';

export function ConversionNavigation({ view, onNavigate }: { view: string; onNavigate: (view: ConversionView) => void }) {
  const [open, setOpen] = useState<string>('');
  useEffect(() => { const group = conversionGroups.find(g => g.items.some(i => `conversions-${i[0]}` === view)); if (group) setOpen(group.label); }, [view]);
  return <nav className="conversion-navigation" aria-label="Conversion navigation">{conversionGroups.map(group => <div className="sidebar-section" key={group.label}>
    <button className="section-title section-toggle" type="button" aria-expanded={open === group.label} onClick={() => setOpen(open === group.label ? '' : group.label)}>
      <group.icon size={16} /><span>{group.label}</span>{open === group.label ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
    </button>
    {open === group.label && <div className="sidebar-submenu">{group.items.map(([id, label]) => <button className={`settings-link ${view === `conversions-${id}` ? 'active' : ''}`} aria-current={view === `conversions-${id}` ? 'page' : undefined} key={id} onClick={() => onNavigate(`conversions-${id}`)}>{label}</button>)}</div>}
  </div>)}</nav>;
}

