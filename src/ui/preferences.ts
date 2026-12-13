function preferenceKey(key: string): string {
  const configuredBase = typeof document === 'undefined' ? '' : document.querySelector<HTMLMetaElement>('meta[name="omnidock-demo-base"]')?.content;
  const base = configuredBase && /^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+$/.test(configuredBase) ? configuredBase : '/demo';
  const demo = typeof location !== 'undefined' && (location.pathname === base || location.pathname.startsWith(base + '/'));
  return demo ? 'demo.' + key : key;
}

export const DEFAULT_REFRESH_INTERVAL_SECONDS = 10;

export function readPreference(key: string): string | null {
  try {
    return localStorage.getItem(preferenceKey(key));
  } catch {
    return null;
  }
}

export function writePreference(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(preferenceKey(key));
    else localStorage.setItem(preferenceKey(key), value);
  } catch {
    // Preferences stay in React state when browser storage is unavailable.
  }
}

export function parseRefreshInterval(value: string | null): number {
  if (value === null || value.trim() === "") return DEFAULT_REFRESH_INTERVAL_SECONDS;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 0) return DEFAULT_REFRESH_INTERVAL_SECONDS;
  return Math.min(300, Math.round(seconds));
}
