// Small independent collector. It never calls a Pixel or creates a conversion.
export const visitTrackerFactory = String.raw`function createVisitTracker(allowed, update) {
  const key = 'dockzon_visit_v1', seenKey = 'dockzon_seen_v1';
  let current = null, last = performance.now(), visible = document.visibilityState !== 'hidden';
  function persist(session) { sessionStorage.setItem(key, JSON.stringify(session)); }
  function tick() {
    const time = performance.now(), elapsed = time - last; last = time;
    if (!allowed()) { current = null; return; }
    if (current && visible && elapsed >= 0 && elapsed < 60000) {
      current.visit.duration_ms = Math.min(86400000, current.visit.duration_ms + Math.round(elapsed));
      try { const session = JSON.parse(sessionStorage.getItem(key));
        if (session.id === current.visit.session_id && Date.now() - session.last <= 1800000) { session.last = Date.now(); persist(session); }
      } catch { /* No persistent storage means no durable visit classification. */ }
    }
  }
  function flush() { tick(); if (current && current.visit.duration_ms > 0) update(current.path, { ...current.visit }); }
  function start(pageId, path) {
    flush(); const previousPath = current?.path; current = null;
    if (!allowed()) return;
    try {
      let session = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (!session || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(session.id) || !Number.isInteger(session.depth) || session.depth < 0 || session.depth >= 10000 || !Number.isFinite(session.last) || session.last > Date.now() || Date.now() - session.last > 1800000 || typeof session.returning !== 'boolean') {
        session = { id: crypto.randomUUID(), depth: 0, last: Date.now(), returning: localStorage.getItem(seenKey) === '1' };
      }
      session.depth++; session.last = Date.now(); persist(session); localStorage.setItem(seenKey, '1');
      let referrer = '';
      try { if (previousPath) referrer = location.origin + previousPath;
        else if (document.referrer) { const url = new URL(document.referrer); if (/^https?:$/.test(url.protocol) && !url.username && !url.password) referrer = url.origin + (url.origin === location.origin ? url.pathname : '/'); }
      } catch { /* Referrer absent. */ }
      current = { path, visit: { session_id: session.id, page_id: pageId, page_depth: session.depth, returning: session.returning, referrer, duration_ms: 0 } };
      last = performance.now(); visible = document.visibilityState !== 'hidden';
      return { ...current.visit };
    } catch { return undefined; }
  }
  setInterval(flush, 15000);
  document.addEventListener('visibilitychange', () => { flush(); visible = document.visibilityState !== 'hidden'; });
  addEventListener('pagehide', () => { flush(); visible = false; });
  return { start, flush, stop() { current = null; }, context() { tick(); return current ? { ...current.visit } : undefined; } };
}`;
