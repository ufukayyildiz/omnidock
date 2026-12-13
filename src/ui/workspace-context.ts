function localMetaPath(name: string, fallback: string): string {
  const value = typeof document === 'undefined' ? '' : document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content;
  return value && /^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+$/.test(value) ? value : fallback;
}

export const demoBasePath = localMetaPath('omnidock-demo-base', '/demo');
export const demoExitPath = localMetaPath('omnidock-demo-exit', '/');
export const isDemoMode = typeof location !== 'undefined' && (location.pathname === demoBasePath || location.pathname.startsWith(demoBasePath + '/'));

export function exitDemo(): void {
  if (window.top && window.top !== window) window.top.location.href = demoExitPath;
  else window.location.assign(demoExitPath);
}

export function workspaceApiPath(path: string): string {
  return isDemoMode && path.startsWith('/api/') ? demoBasePath + path : path;
}

export function workspaceFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(workspaceApiPath(path), { ...init, ...(isDemoMode ? { credentials: 'omit' as const } : {}) });
}
