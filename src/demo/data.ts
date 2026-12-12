import type { BootstrapPayload, ThreadRow, BucketObjectRow } from '../ui/types';
import type { Connection, EventRow, Source, Stats } from '../conversions/shared/contracts';

// Invented examples only. This module has no bindings, credentials or production imports.
export function demoData() {
  const now = Date.now(), stamp = new Date(now).toISOString(), seconds = Math.floor(now / 1000);
  const ago = (hours: number) => new Date(now - hours * 3600_000).toISOString();
  const domains = ['northstar.example', 'atelier.example'].map((domain, i) => ({ id: `demo-domain-${i}`, domain, zone_id: null, source: 'demo', sending_enabled: 1, routing_enabled: 1, catch_all_enabled: i === 0 ? 1 : 0, is_default: i === 0 ? 1 : 0, worker_rule_id: null, status: 'active', last_synced_at: stamp, created_at: stamp, updated_at: stamp }));
  const mailboxes = ['support@northstar.example', 'hello@atelier.example'].map((address, i) => ({ id: `demo-mailbox-${i}`, domain_id: domains[i].id, address, local_part: address.split('@')[0], display_name: i === 0 ? 'Northstar Support' : 'Atelier Studio', enabled: 1, routing_enabled: 1, routing_rule_id: null, created_at: stamp, updated_at: stamp }));
  const mail = [
    ['Ava Morgan', 'ava@example.com', 'Your workspace, all in one place', 'Welcome to the fictional Northstar workspace. Explore email, files and conversion delivery from the shared navigation.', 'inbox', 0, 1],
    ['Luis Ortega', 'luis@example.com', 'Spring collection — final artwork', 'The fictional artwork is ready for review. Open Buckets to inspect the sample project brief and launch checklist.', 'inbox', 0, 3],
    ['Mira Chen', 'mira@example.com', 'Delivery report for the sample store', 'The demo store shows simulated Meta, LinkedIn and Google Ads events. None of these events were sent to advertising platforms.', 'inbox', 0, 5],
    ['Noah Ellis', 'noah@example.com', 'Question about our sample order', 'Could you share the estimated delivery date for sample order NS-1042? This email is invented for the public demo.', 'inbox', 1, 12],
    ['Northstar Support', 'support@northstar.example', 'Re: Sample order NS-1042', 'Your fictional order is scheduled for next week. No email is sent from this read-only demonstration.', 'sent', 0, 18],
    ['Atelier Studio', 'hello@atelier.example', 'Studio notes and project handover', 'Thanks for the sample handover. All files and contact details in this workspace are fictional.', 'archive', 1, 24],
    ['Sample filter', 'filter@example.com', 'Example junk message', 'This invented message demonstrates the junk folder. It contains no active offers or external tracking.', 'junk', 0, 30],
    ['Demo notification', 'notification@example.com', 'An old demonstration notice', 'This fictional notice is in the deleted folder so visitors can inspect the retained workflow.', 'trash', 0, 48],
  ] as const;
  const threads: ThreadRow[] = mail.map(([name, email, subject, body, folder, other, hours], i) => ({
    id: `demo-message-${i}`, thread_id: `demo-thread-${i}`, direction: folder === 'sent' ? 'outbound' : 'inbound', mailbox: mailboxes[other].address, domain: domains[other].domain,
    from_address: email, from_name: name, to_json: JSON.stringify([mailboxes[other].address]), cc_json: '[]', bcc_json: '[]', subject, snippet: body, text_body: body, html_body: null,
    message_id: `<demo-${i}@example.com>`, in_reply_to: null, references_header: null, raw_r2_key: null, sent_status: folder === 'sent' ? 'sent' : null, sent_message_id: null, error: null,
    read_at: i < 2 ? null : ago(hours), archived_at: folder === 'archive' ? ago(hours) : null, deleted_at: folder === 'trash' ? ago(hours) : null, junk_at: folder === 'junk' ? ago(hours) : null,
    external_account_id: null, external_folder: null, external_uid: null, external_deleted_at: null, received_at: ago(hours), created_at: ago(hours), message_count: 1, unread_count: i < 2 ? 1 : 0, latest_at: ago(hours),
  }));
  const contacts = ['Ava Morgan', 'Luis Ortega', 'Mira Chen', 'Noah Ellis'].map((name, i) => ({ id: `demo-contact-${i}`, name, email: `${name.split(' ')[0].toLowerCase()}@example.com`, company: i % 2 ? 'Atelier Studio (fictional)' : 'Northstar Studio (fictional)', phone: `+1 202 555 010${i}`, tags: i % 2 ? 'design,partner' : 'customer,demo', notes: 'Fictional contact for the public demonstration.', source: 'demo', created_at: stamp, updated_at: stamp }));
  const signatures = mailboxes.map((box, i) => ({ id: `demo-signature-${i}`, mailbox_id: box.id, text_signature: `${box.display_name}\nFictional demonstration team`, html_signature: `<p><strong>${box.display_name}</strong><br>Fictional demonstration team</p>`, enabled: 1, created_at: stamp, updated_at: stamp }));
  const buckets = [{ id: 'demo-files', name: 'Northstar files', binding: 'DEMO_FILES', configured: true, writable: false, description: 'Fictional files. Public demo, read-only.' }];
  const files = [
    { key: 'projects/launch-brief.txt', name: 'launch-brief.txt', text: 'NORTHSTAR STUDIO — FICTIONAL PROJECT BRIEF\n\nGoal: present email, files and conversion operations in one workspace.\nLaunch: sample spring collection.\nDeliverables: a fictional product page, sample artwork and a demonstration campaign.\n\nAll information is invented for the OmniDock public demo.' },
    { key: 'reports/delivery-summary.csv', name: 'delivery-summary.csv', text: 'provider,simulated_deliveries,status\nMeta,120,simulated\nLinkedIn,48,simulated\nGoogle Ads,92,simulated\n' },
    { key: 'welcome.txt', name: 'welcome.txt', text: 'Welcome to the OmniDock demo. Browse sample email, contacts, file previews, conversion events and platform connections. This workspace is read-only and never sends email or advertising events.' },
  ];
  const objects: BucketObjectRow[] = files.map(f => ({ key: f.key, name: f.name, size: new TextEncoder().encode(f.text).length, uploaded: stamp, etag: 'demo-etag-' + f.name, contentType: f.name.endsWith('.csv') ? 'text/csv' : 'text/plain' }));
  const externalAccounts = [{ id: 'demo-external', provider: 'gmail', email: 'studio@example.com', display_name: 'Fictional external inbox', username: 'studio@example.com', auth_type: 'app_password', credential_secret_name: null, imap_host: 'imap.example.com', imap_port: 993, imap_security: 'ssl', smtp_host: 'smtp.example.com', smtp_port: 587, smtp_security: 'starttls', inbound_enabled: 1, outbound_enabled: 1, status: 'active', last_checked_at: stamp, notes: 'Example profile only. No credentials or provider connection exist.', created_at: stamp, updated_at: stamp }];
  const stats = { inbox: 4, sent: 1, archive: 1, junk: 1, trash: 1, mailboxes: 2, contacts: 4, external_accounts: 1, audit_logs: 3 };
  const bootstrap: BootstrapPayload = { ok: true, managementHost: 'Public demo · Northstar Studio', domains, mailboxes, contacts, signatures, buckets, externalAccounts, stats, threads: threads.slice(0, 4) };
  const sources: Source[] = domains.map((d, i) => ({ id: `demo-source-${i}`, name: i ? 'Atelier Studio' : 'Northstar Store', website_url: 'https://' + d.domain, active: 1, created_at: seconds - 86400 * 20 }));
  const connections: Connection[] = ['meta', 'linkedin', 'google'].map((provider, i) => ({ id: `demo-connection-${i}`, source_id: sources[i === 1 ? 1 : 0].id, source_name: sources[i === 1 ? 1 : 0].name, provider, dataset_id: ['100000000000001', '100000001', '1234567890'][i], api_version: provider === 'meta' ? 'v26.0' : provider === 'google' ? 'v25' : '202609', test_mode: 1, test_event_code: 'DEMO_ONLY', active: 1, created_at: seconds - 86400 * 10, updated_at: seconds - 86400, meta_key_id: i === 0 ? 'demo-meta-key' : null, linkedin_key_id: i === 1 ? 'demo-linkedin-key' : null, google_key_id: i === 2 ? 'demo-google-key' : null, key_name: `Fictional ${provider} connection`, key_active: 1, pixel_name: 'Demo store pixel', last_live_event: null, mappings: [{ event_name: 'Purchase', conversion_id: '100000001' }], google_mappings: [{ event_name: 'Purchase', conversion_id: '100000001', mode: 'leads' }] }));
  const events: EventRow[] = Array.from({ length: 42 }, (_, i) => {
    const connection = connections[i % 3], source = sources.find(s => s.id === connection.source_id)!;
    const status = i % 14 === 0 ? 'failed' : i % 9 === 0 ? 'retry' : i % 10 === 0 ? 'pending' : 'delivered';
    const time = Math.floor(seconds / 86400) * 86400 - Math.floor(i / 6) * 86400 + (i % 6) * 1800;
    return { id: `demo-event-${i}`, source_id: source.id, source_name: source.name, connection_id: connection.id, provider: connection.provider, dataset_id: connection.dataset_id,
      event_name: ['Purchase', 'PageView', 'CompleteRegistration'][i % 3], event_id: `fictional-order-${1042 + i}`, event_time: time, test_mode: 1, status, attempts: status === 'retry' ? 2 : status === 'pending' ? 0 : 1, next_attempt_at: seconds + 60,
      error_code: status === 'failed' ? 'DEMO_EXAMPLE_FAILURE' : null, error_message: status === 'failed' ? 'Simulated destination error. This event was never submitted.' : null, trace_id: 'fictional-trace-' + i, match_fields: JSON.stringify(['em', 'external_id']), value: i % 3 === 0 ? 49 + i : null, currency: i % 3 === 0 ? 'USD' : null, created_at: time, delivered_at: status === 'delivered' ? time + 2 : null,
      event_source_url: source.website_url + (i % 3 ? '/collection' : '/thanks'), page_domain: new URL(source.website_url).hostname, country: ['US', 'TR', 'ES'][i % 3], page_depth: 1 + i % 5, referrer: 'https://search.example/', duration_ms: 45000 + i * 1000, returning: i % 2, delivery_mode: connection.provider === 'google' ? 'leads' : null };
  });
  const delivered = events.filter(e => e.status === 'delivered');
  const overview: Stats = { total: events.length, delivered: delivered.length, pending: events.filter(e => ['pending', 'retry'].includes(e.status)).length, failed: events.filter(e => e.status === 'failed').length, test: events.length, test_delivered: delivered.length, sources: sources.length, connections: connections.length, meta_connections: 1, linkedin_connections: 1, google_connections: 1,
    daily: Array.from({length: 7}, (_, i) => { const day = new Date(now - (6-i)*86400_000).toISOString().slice(0,10), daily = events.filter(e => new Date(e.created_at*1000).toISOString().startsWith(day)); return {day,total:daily.length,delivered:daily.filter(e=>e.status==='delivered').length}; }), recent: events.slice(0,6), match: [{field:'em',count:events.length},{field:'external_id',count:events.length}] };
  return { now, stamp, seconds, bootstrap, threads, files, objects, sources, connections, events, overview };
}
