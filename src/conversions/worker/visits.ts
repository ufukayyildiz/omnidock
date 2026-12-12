import { eventPageUrl } from '../shared/event-page';
import type { Visit } from '../shared/visit';
import type { AppEnv } from './types';

export function visitStatement(env: AppEnv, sourceId: string, pageUrl: string, visit: Visit) {
  const page = eventPageUrl(pageUrl)!;
  const referrer = visit.referrer ? eventPageUrl(visit.referrer)! : '';
  // A late/retried heartbeat only increases time for this source/page/session.
  return env.DB.prepare(`INSERT INTO visit_pages
    (source_id,page_id,session_id,page_url,country,page_depth,referrer,is_returning,duration_ms)
    VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(source_id,page_id) DO UPDATE SET duration_ms=max(visit_pages.duration_ms,excluded.duration_ms)
    WHERE visit_pages.session_id=excluded.session_id AND visit_pages.page_url=excluded.page_url`)
    .bind(sourceId, visit.page_id, visit.session_id, page,
      visit.country && visit.country !== 'XX' ? visit.country : null,
      visit.page_depth, referrer, Number(visit.returning), visit.duration_ms);
}
