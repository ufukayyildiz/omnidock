import { Select } from "../../../ui/WorkspaceSelect";
import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Code2, FlaskConical, RefreshCw, Send } from 'lucide-react';
import { batchSchema, type Source, type Connection } from '../../shared/contracts';
import { api, useResource } from '../api';
import { ErrorBox, Field, PageTitle, Submit } from '../ui';

function example(source?: Source, eventName = 'PageView') {
  return JSON.stringify(
    {
      event_name: eventName,
      event_id: `test_${crypto.randomUUID()}`,
      event_time: Math.floor(Date.now() / 1000),
      action_source: 'website',
      event_source_url: source?.website_url || 'https://sirketiniz.com',
      user_data: { external_id: 'omnidock-test-user', client_user_agent: navigator.userAgent },
      ...(eventName === 'Purchase'
        ? { custom_data: { value: 149.9, currency: 'TRY', order_id: 'TEST-001' } }
        : {}),
    },
    null,
    2,
  );
}
export default function TestEvents({
  writable,
  navigate,
}: {
  writable: boolean;
  navigate: (page: string) => void;
}) {
  const sources = useResource<Source[]>('admin/sources'),
    connections = useResource<Connection[]>('admin/connections');
  const [sourceId, setSourceId] = useState(''),
    [eventName, setEventName] = useState('PageView');
  const [payload, setPayload] = useState(() => example()),
    [consent, setConsent] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [result, setResult] = useState<{ accepted: number; duplicates: number } | null>(null);
  const available =
    sources.data?.filter(
      (s) => s.active && connections.data?.some((c) => c.provider === 'meta' && c.source_id === s.id && c.active && c.test_event_code),
    ) || [];
  const source = sources.data?.find((s) => s.id === sourceId);
  useEffect(() => {
    if (!sourceId && available.length) {
      setSourceId(available[0].id);
      setPayload(example(available[0]));
    }
  }, [sources.data, connections.data, sourceId]);
  function reset(id = sourceId, name = eventName) {
    setPayload(
      example(
        sources.data?.find((s) => s.id === id),
        name,
      ),
    );
    setResult(null);
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const input = batchSchema.parse({ consent, data: [JSON.parse(payload)] });
      setResult(await api('admin/test/' + sourceId, { method: 'POST', body: input }));
    } catch (err) {
      setError(err instanceof SyntaxError ? 'Olay yükü geçerli JSON olmalı.' : (err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="OLAY YÖNETİMİ / TEST LABORATUVARI"
        title="Test olayları"
        description="Entegrasyonunuzu Meta Test Events ile uçtan uca doğrulayın."
      />
      <ErrorBox message={sources.error || connections.error} />
      <div className="test-layout">
        <section className="panel">
          <div className="panel-head">
            <h2>
              <FlaskConical size={18} />
              Olay gönder
            </h2>
            <span className="test-label">YALNIZCA TEST</span>
          </div>
          <form className="panel-body" onSubmit={send}>
            <ErrorBox message={error} />
            <div className="form-grid">
              <Field label="Veri kaynağı">
                <Select
                  value={sourceId}
                  onChange={(e) => {
                    setSourceId(e.target.value);
                    reset(e.target.value);
                  }}
                  required
                >
                  <option value="">Kaynak seçin</option>
                  {available.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Örnek olay">
                <Select
                  value={eventName}
                  onChange={(e) => {
                    setEventName(e.target.value);
                    reset(sourceId, e.target.value);
                  }}
                >
                  {[
                    'PageView',
                    'ViewContent',
                    'AddToCart',
                    'InitiateCheckout',
                    'Purchase',
                    'Lead',
                    'CompleteRegistration',
                    'Contact',
                  ].map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="editor-head">
              <span>
                <Code2 size={15} />
                OLAY YÜKÜ · JSON
              </span>
              <button type="button" className="text-button" onClick={() => reset()}>
                <RefreshCw size={13} />
                Örneği yenile
              </button>
            </div>
            <textarea
              className="code-editor"
              aria-label="Olay JSON yükü"
              value={payload}
              onChange={(e) => setPayload(e.target.value)}
              spellCheck={false}
              rows={16}
            />
            <label className="checkbox consent">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                required
              />
              <span>
                Test verilerinin Meta’ya gönderilmesini onaylıyorum; gerçek kişi bilgisi kullanıyorsam gerekli
                izne sahibim.
              </span>
            </label>
            <div className="form-actions">
              <Submit
                busy={busy}
                disabled={!writable || !source || !available.some((s) => s.id === sourceId)}
              >
                <Send size={16} />
                Test olayı gönder
              </Submit>
            </div>
            {result && (
              <div className="notice success">
                {result.accepted} olay kuyruğa alındı, {result.duplicates} tekrar kayıt önlendi. Meta kabul
                durumunu Olay Kayıtları’ndan kontrol edin.
              </div>
            )}
          </form>
        </section>
        <aside className="test-help">
          <div className="panel">
            <div className="panel-head">
              <h2>Doğrulama adımları</h2>
            </div>
            <ol className="guide-steps">
              <li>
                <strong>Meta Events Manager’ı açın</strong>
                <p>Dataset’inizde Test Events sekmesine gidin.</p>
              </li>
              <li>
                <strong>Test kodunuzu kaydedin</strong>
                <p>Platform Bağlantıları ekranında Test Events kodunu ekleyin.</p>
              </li>
              <li>
                <strong>Bu ekrandan olay gönderin</strong>
                <p>Bağlantı canlı olsa bile bu araç test kodu kullanır.</p>
              </li>
              <li>
                <strong>Her iki sonucu kontrol edin</strong>
                <p>OmniDock kaydında “Kabul edildi”, Meta’da server event kaydı görmelisiniz.</p>
              </li>
            </ol>
          </div>
          {!available.length && (
            <div className="notice warning">
              Test göndermek için etkin bir kaynak, etkin Meta bağlantısı ve Test Events kodu gerekli.
            </div>
          )}
          <button className="button full" onClick={() => navigate('events')}>
            Olay kayıtlarına git
            <ArrowRight size={15} />
          </button>
          <a
            className="text-link"
            href="https://business.facebook.com/events_manager2"
            target="_blank"
            rel="noreferrer"
          >
            Meta Events Manager ↗
          </a>
        </aside>
      </div>
    </>
  );
}
