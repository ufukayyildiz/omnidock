import { Select } from "../../../ui/WorkspaceSelect";
import { useEffect, useState, type FormEvent } from 'react';
import { Activity, ArrowRight, ChevronLeft, ChevronRight, Clock3, Columns3, RefreshCw, Search } from 'lucide-react';
import type { Attempt, EventRow, Source } from '../../shared/contracts';
import { eventPageUrl } from '../../shared/event-page';
import { eventColumnIds } from '../../shared/visit';
import { api, useResource } from '../api';
import { Badge, CopyButton, date, Empty, ErrorBox, Loading, Modal, PageTitle } from '../ui';

type Column = typeof eventColumnIds[number];
const columnLabels: Record<Column, string> = { event: 'Olay', source: 'Kaynak', provider: 'Platform', domain: 'Alan adı', page: 'Ziyaret edilen sayfa', country: 'Ülke', depth: 'Derinlik', referrer: 'Yönlendiren', duration: 'Geçirilen süre', returning: 'Tekrarlı ziyaret', status: 'Durum', mode: 'Mod', attempts: 'Deneme', received: 'Alınma zamanı' };
const countryNames = new Intl.DisplayNames(['tr'], { type: 'region' });
const countryName = (code?: string | null) => code ? `${countryNames.of(code) || code} (${code})` : '—';
const duration = (ms?: number | null) => ms == null ? '—' : `${Math.floor(ms / 60000)} dk ${Math.floor(ms / 1000) % 60} sn`;
const returning = (value?: number | null) => value == null ? '—' : value ? 'Tekrar' : 'İlk ziyaret';

export default function Events({
  writable,
  initialStatus = 'all',
}: {
  writable: boolean;
  initialStatus?: string;
}) {
  const sources = useResource<Source[]>('admin/sources');
  const domains = useResource<string[]>('admin/event-domains', 30000);
  const preferences = useResource<{ columns: Column[] }>('admin/preferences/events');
  const [columns, setColumns] = useState<Column[] | null>(null);
  const [draft, setDraft] = useState<Column[] | null>(null);
  const [saving, setSaving] = useState(false), [saveError, setSaveError] = useState(''), [saved, setSaved] = useState(false);
  useEffect(() => { if (preferences.data) setColumns(preferences.data.columns); }, [preferences.data]);
  const visible = eventColumnIds.filter(id => columns?.includes(id));
  const [filters, setFilters] = useState({ status: initialStatus, source: 'all', provider: 'all', domain: 'all', mode: 'all', q: '' }),
    [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const params = new URLSearchParams({ ...filters, page: String(page) });
  const events = useResource<{ items: EventRow[]; total: number; page: number }>(
    'admin/events?' + params,
    30000,
  );
  function filter(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setFilters({
      status: String(f.get('status')),
      source: String(f.get('source')),
      provider: String(f.get('provider')),
      domain: String(f.get('domain')),
      mode: String(f.get('mode')),
      q: String(f.get('q')),
    });
    setPage(1);
  }
  async function saveColumns() {
    setSaving(true); setSaveError('');
    try {
      const result = await api<{ columns: Column[] }>('admin/preferences/events', { method: 'PUT', body: { columns: draft } });
      setColumns(result.columns); setDraft(null); setSaved(true);
    } catch (error) { setSaveError((error as Error).message); }
    finally { setSaving(false); }
  }
  return (
    <>
      <PageTitle
        eyebrow="OLAY YÖNETİMİ / GÖNDERİMLER"
        title={initialStatus === 'failed' ? 'Başarısız gönderimler' : 'Olay kayıtları'}
        description="Olayları kaynaktan platform yanıtına kadar takip edin."
        actions={
          <div className="actions">
          <button className="button" disabled={!columns} onClick={() => { setDraft([...(columns || [])]); setSaveError(''); setSaved(false); }}><Columns3 size={16} /> Sütunlar</button>
          <button className="button" onClick={() => { events.reload(); domains.reload(); preferences.reload(); }}>
            <RefreshCw size={16} />
            Yenile
          </button>
          </div>
        }
      />
      <ErrorBox message={events.error || sources.error || domains.error || preferences.error} />
      {saved && <p className="notice success" role="status">Sütun görünümü hesabınıza kaydedildi.</p>}
      <section className="panel">
        <form className="filters" onSubmit={filter}>
          <div className="search-input">
            <Search size={17} />
            <input name="q" placeholder="Olay, ziyaret edilen sayfa veya event_id ara…" aria-label="Olay ara" maxLength={100} />
          </div>
          <Select name="source" aria-label="Veri kaynağı">
            <option value="all">Tüm kaynaklar</option>
            {sources.data?.map((source) => (
              <option key={source.id} value={source.id}>
                {source.name}
              </option>
            ))}
          </Select>
          <Select name="domain" aria-label="Alan adı">
            <option value="all">Tüm alan adları</option>
            {domains.data?.map(domain => <option key={domain} value={domain}>{domain}</option>)}
          </Select>
          <Select name="provider" aria-label="Platform">
            <option value="all">Tüm platformlar</option>
            <option value="meta">Meta</option>
            <option value="linkedin">LinkedIn</option>
            <option value="google">Google Ads</option>
          </Select>
          <Select name="status" aria-label="Gönderim durumu" defaultValue={initialStatus}>
            <option value="all">Tüm durumlar</option>
            <option value="delivered">Kabul edildi</option>
            <option value="pending">Kuyrukta</option>
            <option value="processing">Gönderiliyor</option>
            <option value="retry">Tekrar bekliyor</option>
            <option value="failed">Başarısız</option>
          </Select>
          <Select name="mode" aria-label="Olay modu">
            <option value="all">Tüm modlar</option>
            <option value="test">Test</option>
            <option value="live">Canlı</option>
          </Select>
          <button className="button" type="submit">
            Filtrele
          </button>
        </form>
        {(events.loading && !events.data) || !columns ? (
          <Loading />
        ) : events.data?.items.length ? (
          <div className="table-scroll">
            <table className="events-table">
              <thead>
                <tr>
                  {visible.map(id => <th key={id} scope="col">{columnLabels[id]}</th>)}
                  <th />
                </tr>
              </thead>
              <tbody>
                {events.data.items.map((event) => (
                  <tr key={event.id}>
                    {visible.map(id => <td key={id} className={['page', 'referrer'].includes(id) ? 'event-page-cell' : undefined}><EventCell column={id} event={event} /></td>)}
                    <td>
                      <button
                        className="icon-button"
                        aria-label={`${event.event_id} olay ayrıntısı`}
                        onClick={() => setSelected(event.id)}
                      >
                        <ArrowRight size={17} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={
              Object.values(filters).some((v) => v && v !== 'all')
                ? 'Filtreye uygun olay yok'
                : 'Henüz olay kaydı yok'
            }
            description="Gönderilen olayların durumu, denemeleri ve platform yanıtı bu ekranda görünür."
          />
        )}
        <div className="pagination">
          <span>
            {events.data?.total || 0} kayıt · Sayfa {page}
          </span>
          <div className="actions">
            <button className="button small" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft size={15} />
              Önceki
            </button>
            <button
              className="button small"
              disabled={page * 25 >= (events.data?.total || 0)}
              onClick={() => setPage((p) => p + 1)}
            >
              Sonraki
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </section>
      <div className="info-strip">
        <Clock3 size={17} />
        <p>
          Derinlik, bu tarayıcı sekmesindeki 30 dakikalık hareketsizlikle sonlanan oturumun sayfa sırasıdır.
          Süre, sayfanın görünür kaldığı ölçülen toplam zamandır; açık sayfalarda güncellenir.
          Tekrar bilgisi aynı site ve tarayıcının önceki oturumuna dayanır. Ülke IP konumundan alınır.
          Eski veya bu bilgileri iletmeyen olaylarda “—” gösterilir.
        </p>
      </div>
      {draft && <Modal title="Görünür sütunlar" onClose={() => { if (!saving) setDraft(null); }}>
        <p>Seçiminiz hesabınıza kaydedilir; yenileme ve tekrar girişte korunur.</p>
        <ErrorBox message={saveError} />
        <div className="event-column-options">
          {eventColumnIds.map(id => <label key={id}><input type="checkbox" disabled={id === 'event' || saving} checked={draft.includes(id)} onChange={e => setDraft(e.target.checked ? [...draft, id] : draft.filter(value => value !== id))} />{columnLabels[id]}</label>)}
        </div>
        <div className="form-actions">
          <button className="button" disabled={saving} onClick={() => setDraft([...eventColumnIds])}>Tümünü göster</button>
          <button className="button" disabled={saving} onClick={() => setDraft(null)}>Vazgeç</button>
          <button className="button primary" disabled={saving} onClick={saveColumns}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</button>
        </div>
      </Modal>}
      {selected && (
        <EventDetail
          id={selected}
          writable={writable}
          onClose={() => {
            setSelected(null);
            events.reload();
          }}
        />
      )}
    </>
  );
}
function EventCell({ column, event }: { column: Column; event: EventRow }) {
  switch (column) {
    case 'event': return <><strong>{event.event_name}</strong><small className="mono truncate">{event.event_id}</small></>;
    case 'source': return <>{event.source_name}</>;
    case 'provider': return <>{event.provider === 'google' ? 'Google Ads' : event.provider === 'linkedin' ? 'LinkedIn' : 'Meta'}</>;
    case 'domain': return <>{event.page_domain || '—'}</>;
    case 'page': return <EventPage value={event.event_source_url} />;
    case 'country': return <>{countryName(event.country)}</>;
    case 'depth': return <>{event.page_depth == null ? '—' : `${event.page_depth}. sayfa`}</>;
    case 'referrer': return event.referrer ? <EventPage value={event.referrer} /> : <>{event.referrer === '' ? 'Doğrudan / bildirilmedi' : '—'}</>;
    case 'duration': return <>{duration(event.duration_ms)}</>;
    case 'returning': return <>{returning(event.returning)}</>;
    case 'status': return <><Badge status={event.status} />{event.google_request_id && event.status === 'retry' && <small>Google işleme sonucu bekleniyor</small>}</>;
    case 'mode': return <Badge tone={event.test_mode ? 'warning' : 'blue'}>{event.test_mode ? 'Test' : 'Canlı'}</Badge>;
    case 'attempts': return <>{event.attempts}</>;
    case 'received': return <>{date(event.created_at)}</>;
  }
}
function EventPage({ value }: { value: string | null }) {
  const url = eventPageUrl(value);
  return url ? (
    <a className="event-page-link mono" href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
      {url}
    </a>
  ) : <span className="muted">Kayıtlı değil</span>;
}
function EventDetail({ id, writable, onClose }: { id: string; writable: boolean; onClose: () => void }) {
  const { data, error, reload } = useResource<{ event: EventRow; attempts: Attempt[] }>(
    'admin/events/' + id,
    5000,
  );
  const [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState('');
  async function retry() {
    setBusy(true);
    try {
      await api(`admin/events/${id}/retry`, { method: 'POST' });
      reload();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Olay ayrıntısı" onClose={onClose} wide>
      <ErrorBox message={error || actionError} />
      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="detail-title">
            <h2>{data.event.event_name}</h2>
            <Badge tone="blue">{data.event.provider === 'google' ? 'Google Ads' : data.event.provider === 'linkedin' ? 'LinkedIn' : 'Meta'}</Badge>
            <Badge status={data.event.status} />
            <Badge tone={data.event.test_mode ? 'warning' : 'blue'}>
              {data.event.test_mode ? 'Test' : 'Canlı'}
            </Badge>
          </div>
          <dl className="details">
            <div>
              <dt>Event ID</dt>
              <dd className="mono">{data.event.event_id}</dd>
            </div>
            <div>
              <dt>Kaynak</dt>
              <dd>{data.event.source_name}</dd>
            </div>
            <div className="detail-page">
              <dt>Ziyaret edilen sayfa</dt>
              <dd><EventPage value={data.event.event_source_url} /></dd>
            </div>
            {(['domain', 'country', 'depth', 'referrer', 'duration', 'returning'] as const).map(column => <div key={column}><dt>{columnLabels[column]}</dt><dd><EventCell column={column} event={data.event} /></dd></div>)}
            <div>
              <dt>{data.event.provider !== 'meta' ? 'Dönüşüm kimliği' : 'Dataset'}</dt>
              <dd className="mono">{data.event.dataset_id}</dd>
            </div>
            <div>
              <dt>Olay zamanı</dt>
              <dd>{date(data.event.event_time)}</dd>
            </div>
            <div>
              <dt>Platform kabul zamanı</dt>
              <dd>{date(data.event.delivered_at)}</dd>
            </div>
            <div>
              <dt>İletilen eşleştirme alanları</dt>
              <dd className="mono">{JSON.parse(data.event.match_fields).join(', ')}</dd>
            </div>
            <div>
              <dt>Platform trace ID</dt>
              <dd className="mono">{data.event.trace_id || '—'}</dd>
            </div>
            <div>
              <dt>Tutar</dt>
              <dd>{data.event.value === null ? '—' : `${data.event.value} ${data.event.currency}`}</dd>
            </div>
          </dl>
          {data.event.provider === 'google' && <dl className="details"><div><dt>Google işlemi</dt><dd>{data.event.delivery_mode}</dd></div><div><dt>İşlem kimliği</dt><dd className="mono">{data.event.google_transaction_id}</dd></div><div><dt>Google request ID</dt><dd className="mono">{data.event.google_request_id || '—'}</dd></div></dl>}
          {data.event.error_message && (
            <div className="notice warning">
              {data.event.error_code}: {data.event.error_message}
            </div>
          )}
          <div className="section-label">
            <Activity size={16} />
            GÖNDERİM GEÇMİŞİ
          </div>
          {data.attempts.length ? (
            <div className="attempts">
              {data.attempts.map((attempt) => (
                <div className="attempt" key={attempt.id}>
                  <Badge status={attempt.status} />
                  <div>
                    <strong>{attempt.message}</strong>
                    <small>
                      {date(attempt.created_at)} · {attempt.duration_ms} ms · HTTP{' '}
                      {attempt.http_status || '—'} · Deneme {attempt.attempt}
                    </small>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">Henüz gönderim denemesi yapılmadı.</p>
          )}
          <div className="form-actions">
            <CopyButton value={data.event.event_id} label="Event ID kopyala" />
            {writable && ['failed', 'retry'].includes(data.event.status) && (
              <button className="button primary" disabled={busy} onClick={retry}>
                <RefreshCw size={15} />
                {busy ? 'İşleniyor…' : 'Yeniden gönder'}
              </button>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}
