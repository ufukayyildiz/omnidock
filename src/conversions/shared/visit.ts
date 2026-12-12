import { z } from 'zod';
import { eventPageUrl } from './event-page';

// Internal analytics context, never part of an advertising provider payload.
export const visitSchema = z.object({
  session_id: z.string().uuid(),
  page_id: z.string().uuid(),
  page_depth: z.number().int().min(1).max(10000),
  returning: z.boolean(),
  referrer: z.string().max(2048).refine(v => v === '' || eventPageUrl(v) !== null),
  duration_ms: z.number().int().min(0).max(86400000),
  country: z.string().regex(/^[A-Z]{2}$/).optional(),
}).strict();
export type Visit = z.infer<typeof visitSchema>;
export function pageDomain(value?: string | null): string | null {
  const page = eventPageUrl(value);
  return page ? new URL(page).hostname.toLowerCase() : null;
}
export const eventColumnIds = ['event', 'source', 'provider', 'domain', 'page', 'country', 'depth', 'referrer', 'duration', 'returning', 'status', 'mode', 'attempts', 'received'] as const;
export const columnPreferencesSchema = z.object({
  columns: z.array(z.enum(eventColumnIds)).min(1).max(eventColumnIds.length)
    .refine(ids => new Set(ids).size === ids.length && ids.includes('event'), 'Olay sütunu görünür kalmalı.'),
}).strict();
