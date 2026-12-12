import { workspaceFetch } from "../../ui/workspace-context";
import { useCallback, useEffect, useState } from 'react';

let csrf = '';
export function setCsrf(value: string) {
  csrf = value;
}
export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const bridge = document.querySelector<HTMLMetaElement>('meta[name="omnidock-bridge"]')?.content;
  const response = await workspaceFetch(bridge ? bridge + '/api/' + path : '/api/conversions/' + path, {
    method: options.method || 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    signal: options.signal,
    headers: {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const result = await response.json() as { error?: string };
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('auth/'))
      window.dispatchEvent(new Event('session-expired'));
    throw new Error(result.error || 'İşlem tamamlanamadı.');
  }
  return result as T;
}

export function useResource<T>(path: string, refresh = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((v) => v + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api<T>(path, { signal: controller.signal })
      .then((value) => {
        setData(value);
        setError('');
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Veriler alınamadı.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [path, revision]);
  useEffect(() => {
    if (!refresh) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, refresh);
    return () => window.clearInterval(id);
  }, [refresh, reload]);
  return { data, error, loading, reload };
}
