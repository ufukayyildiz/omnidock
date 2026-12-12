export const isDemoMode = typeof location !== 'undefined' && /^\/demo(?:\/|$)/.test(location.pathname);

export function workspaceApiPath(path: string): string {
  return isDemoMode && path.startsWith('/api/') ? '/demo' + path : path;
}

export function workspaceFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(workspaceApiPath(path), { ...init, ...(isDemoMode ? { credentials: 'omit' as const } : {}) });
}
