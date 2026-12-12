import { z } from 'zod';
import { visitSchema } from './visit';

export const providers = [
  { id: 'meta', name: 'Meta', description: 'Facebook & Instagram', available: true },
  { id: 'linkedin', name: 'LinkedIn', description: 'Conversions API', available: true },
  { id: 'google', name: 'Google Ads', description: 'Web & Lead Conversions', available: true },
] as const;

const text = z.string().trim().min(1).max(200);
const hashable = z.union([text, z.array(text).min(1).max(10)]);
const httpUrl = z
  .string()
  .url()
  .max(2048)
  .refine((value) => {
    const u = new URL(value);
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password;
  }, 'Geçerli bir HTTP(S) adresi girin.');

export const sourceSchema = z
  .object({ name: text.max(100), website_url: httpUrl, active: z.boolean().default(true) })
  .strict();
export const connectionSchema = z
  .object({
    source_id: z.string().uuid().optional(),
    source: sourceSchema.optional(),
    provider: z.literal('meta'),
    dataset_id: z.string().regex(/^\d{5,30}$/),
    api_version: z
      .string()
      .regex(/^v\d{2,3}\.0$/)
      .default('v26.0'),
    access_token: z.string().trim().min(20).max(4096).optional(),
    meta_key_id: z.string().uuid().optional(),
    key_name: text.max(100).optional(),
    pixel_name: text.max(100).optional(),
    test_mode: z.boolean().default(true),
    test_event_code: z.string().trim().max(100).optional(),
    active: z.boolean().default(true),
  })
  .strict()
  .refine((value) => !!value.source_id !== !!value.source, {
    message: 'Kayıtlı site seçin veya yeni site girin.',
    path: ['source_id'],
  })
  .refine((value) => !(value.meta_key_id && value.access_token), {
    message: 'Kayıtlı anahtar seçin veya yeni token girin.',
    path: ['meta_key_id'],
  })
  .refine((value) => !value.test_mode || !!value.test_event_code, {
    message: 'Test modunda Meta Test Events kodu gereklidir.',
    path: ['test_event_code'],
  });

export const eventSchema = z
  .object({
    event_name: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,99}$/),
    event_id: text,
    event_time: z.number().int().positive(),
    action_source: z.enum([
      'website',
      'physical_store',
      'phone_call',
      'chat',
      'email',
      'system_generated',
      'other',
    ]),
    event_source_url: httpUrl.optional(),
    visit: visitSchema.optional(),
    user_data: z
      .object({
        em: hashable.optional(),
        ph: hashable.optional(),
        fn: hashable.optional(),
        ln: hashable.optional(),
        ct: hashable.optional(),
        st: hashable.optional(),
        zp: hashable.optional(),
        country: hashable.optional(),
        external_id: hashable.optional(),
        fb_login_id: z.string().regex(/^[0-9]{1,30}$/).optional(),
        li_fat_id: z.string().uuid().optional(),
        gclid: text.max(200).optional(),
        gbraid: text.max(200).optional(),
        wbraid: text.max(200).optional(),
        client_ip_address: z.union([z.ipv4(), z.ipv6()]).optional(),
        client_user_agent: z.string().trim().min(1).max(1024).optional(),
        fbc: z
          .string()
          .max(500)
          .regex(/^fb\.\d+\.\d{13}\.[A-Za-z0-9_-]+$/)
          .optional(),
        fbp: z
          .string()
          .max(200)
          .regex(/^fb\.\d+\.\d{13}\.\d+$/)
          .optional(),
      })
      .strict(),
    google: z
      .object({
        operation: z.enum(['leads', 'enhancement', 'restatement', 'retraction']).optional(),
        ad_user_data: z.enum(['GRANTED', 'DENIED']),
        ad_personalization: z.enum(['GRANTED', 'DENIED']),
        hashes_normalized: z.boolean().optional(),
        order_id: text.optional(),
        adjustment_time: z.number().int().positive().optional(),
        address: z
          .object({
            given_name: text,
            family_name: text,
            country: z.string().regex(/^[A-Za-z]{2}$/),
            postal_code: text.max(20),
          })
          .strict()
          .optional(),
        session_attributes: z.string().min(1).max(4000).optional(),
        customer_type: z.enum(['NEW', 'RETURNING', 'REENGAGED']).optional(),
        customer_value_bucket: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
        cart_data: z
          .object({
            merchant_id: z.string().regex(/^\d{1,30}$/),
            feed_label: text.max(100),
            feed_language: z.string().regex(/^[a-z]{2}$/),
            discount: z.number().nonnegative().optional(),
            items: z
              .array(
                z
                  .object({ id: text, quantity: z.number().positive(), unit_price: z.number().nonnegative() })
                  .strict(),
              )
              .min(1)
              .max(100),
          })
          .strict()
          .optional(),
        custom_variables: z
          .array(z.object({ name: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,99}$/), value: text }).strict())
          .max(20)
          .optional(),
      })
      .strict()
      .optional(),
    custom_data: z
      .object({
        value: z.number().finite().nonnegative().optional(),
        currency: z
          .string()
          .regex(/^[A-Z]{3}$/)
          .optional(),
        content_ids: z.array(text).max(100).optional(),
        content_type: z.enum(['product', 'product_group']).optional(),
        contents: z
          .array(
            z
              .object({
                id: text,
                quantity: z.number().int().positive(),
                item_price: z.number().nonnegative().optional(),
              })
              .strict(),
          )
          .max(100)
          .optional(),
        order_id: text.optional(),
        num_items: z.number().int().nonnegative().optional(),
      })
      .strict()
      .optional(),
    data_processing_options: z.array(z.literal('LDU')).max(1).optional(),
    data_processing_options_country: z.number().int().nonnegative().optional(),
    data_processing_options_state: z.number().int().nonnegative().optional(),
    opt_out: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const data = value.user_data;
    if (
      !(
        data.em ||
        data.ph ||
        data.external_id ||
        data.fb_login_id ||
        data.fbc ||
        data.fbp ||
        data.li_fat_id ||
        data.gclid ||
        data.gbraid ||
        data.wbraid ||
        (data.client_ip_address && data.client_user_agent) ||
        value.google?.address ||
        ['restatement', 'retraction'].includes(value.google?.operation || '')
      )
    )
      context.addIssue({
        code: 'custom',
        path: ['user_data'],
        message: 'Geçerli bir platform eşleştirme alanı gereklidir.',
      });
    if (value.action_source === 'website') {
      if (!value.event_source_url)
        context.addIssue({
          code: 'custom',
          path: ['event_source_url'],
          message: 'Web olaylarında kaynak URL gereklidir.',
        });
      if (!value.user_data.client_user_agent)
        context.addIssue({
          code: 'custom',
          path: ['user_data', 'client_user_agent'],
          message: 'Web olaylarında ziyaretçinin user agent bilgisi gereklidir.',
        });
    }
    if (
      value.event_name === 'Purchase' &&
      (value.custom_data?.value === undefined || !value.custom_data?.currency)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['custom_data'],
        message: 'Purchase için value ve currency gereklidir.',
      });
    }
    if (value.custom_data?.value !== undefined && !value.custom_data.currency) {
      context.addIssue({
        code: 'custom',
        path: ['custom_data', 'currency'],
        message: 'Tutar için para birimi gereklidir.',
      });
    }
    if (
      value.data_processing_options?.includes('LDU') &&
      (value.data_processing_options_country === undefined ||
        value.data_processing_options_state === undefined)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['data_processing_options'],
        message: 'LDU için ülke ve eyalet parametreleri gereklidir (otomatik tespit için 0).',
      });
    }
  });
export const batchSchema = z
  .object({
    consent: z.boolean(),
    provider: z.enum(['meta', 'linkedin', 'google']).optional(),
    validate_only: z.boolean().optional(),
    data: z.array(eventSchema).min(1).max(100),
  })
  .strict();
export const passwordSchema = z.string().min(12, 'Parola en az 12 karakter olmalı.').max(128);
export const loginSchema = z
  .object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) })
  .strict();

export type ConversionEvent = z.infer<typeof eventSchema>;
export type Role = 'owner' | 'admin' | 'viewer';
export type User = { id: string; email: string; name: string; role: Role };
export type Source = { id: string; name: string; website_url: string; active: number; created_at: number };
export type Connection = {
  id: string;
  source_id: string;
  provider: string;
  dataset_id: string;
  api_version: string;
  test_mode: number;
  test_event_code: string | null;
  active: number;
  created_at: number;
  updated_at: number;
  source_name?: string;
  meta_key_id: string | null;
  linkedin_key_id: string | null;
  google_key_id: string | null;
  google_mappings?: GoogleMapping[];
  mappings?: LinkedInMapping[];
  key_name?: string;
  key_active?: number;
  pixel_name?: string;
  last_live_event?: number | null;
};
export type MetaKey = {
  id: string;
  name: string;
  active: number;
  created_at: number;
  updated_at: number;
  connections: number;
};
export type LinkedInMapping = { event_name: string; conversion_id: string };
export type GoogleMode = 'leads' | 'enhancement' | 'restatement' | 'retraction';
export type GoogleMapping = LinkedInMapping & { mode: 'leads' | 'enhancement' };
export type GoogleKey = MetaKey & {
  account_id: string;
  login_account_id: string | null;
  conversion_customer_id: string;
  api_version: string;
  synced_at: number | null;
  customer_data_terms: number;
  enhanced_leads_enabled: number;
};
export type GoogleConversion = {
  key_id: string;
  id: string;
  name: string;
  conversion_type: string;
  category: string;
  enabled: number;
  resource_name: string;
  synced_at: number;
  key_name: string;
  account_id: string;
};
export type LinkedInKey = MetaKey & { account_id: string; api_version: string; synced_at: number | null };
export type LinkedInConversion = {
  key_id: string;
  id: string;
  name: string;
  conversion_type: string;
  enabled: number;
  synced_at: number;
  key_name: string;
  account_id: string;
};
export type MetaPixel = {
  id: string;
  name: string;
  created_at: number;
  updated_at: number;
  connections: number;
};
export type EventRow = {
  id: string;
  source_id: string;
  connection_id: string;
  provider: string;
  dataset_id: string;
  event_name: string;
  event_id: string;
  event_time: number;
  test_mode: number;
  status: string;
  attempts: number;
  next_attempt_at: number;
  error_code: string | null;
  error_message: string | null;
  trace_id: string | null;
  match_fields: string;
  value: number | null;
  currency: string | null;
  created_at: number;
  delivered_at: number | null;
  event_source_url: string | null;
  page_domain?: string | null;
  country?: string | null;
  page_depth?: number | null;
  referrer?: string | null;
  duration_ms?: number | null;
  returning?: number | null;
  delivery_mode?: string | null;
  google_request_id?: string | null;
  google_submitted_at?: number | null;
  google_transaction_id?: string | null;
  source_name?: string;
};
export type ApiKey = {
  id: string;
  source_id: string;
  source_name?: string;
  name: string;
  prefix: string;
  expires_at: number;
  revoked_at: number | null;
  last_used_at: number | null;
  created_at: number;
};
export type Audit = {
  id: string;
  actor: string;
  action: string;
  target_id: string | null;
  created_at: number;
};
export type Attempt = {
  id: string;
  attempt: number;
  status: string;
  http_status: number | null;
  error_code: string | null;
  message: string | null;
  trace_id: string | null;
  duration_ms: number;
  created_at: number;
};
export type Stats = {
  meta_connections: number;
  linkedin_connections: number;
  google_connections: number;
  total: number;
  delivered: number;
  pending: number;
  failed: number;
  test: number;
  test_delivered: number;
  sources: number;
  connections: number;
  daily: { day: string; total: number; delivered: number }[];
  recent: EventRow[];
  match: { field: string; count: number }[];
};
