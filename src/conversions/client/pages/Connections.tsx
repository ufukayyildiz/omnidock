import { Select } from "../../../ui/WorkspaceSelect";
import { useState, type FormEvent } from 'react';
import { ArrowRight, Database, Edit3, Globe2, KeyRound, Link2, Plus, ShieldCheck } from 'lucide-react';
import { providers, type Connection, type Source, type MetaKey, type MetaPixel } from '../../shared/contracts';
import { api, useResource } from '../api';
import { Badge, date, Empty, ErrorBox, Field, Loading, Modal, PageTitle, Submit } from '../ui';
import { LinkedInConnectionForm } from './LinkedInAssets';
import { GoogleConnectionForm } from './GoogleAssets';

export function Sources({ writable }: { writable: boolean }) {
  const { data, loading, error, reload } = useResource<Source[]>('admin/sources');
  const [editing, setEditing] = useState<Source | 'new' | null>(null);
  return (
    <>
      <PageTitle
        eyebrow="BAĞLANTILAR / VERİ KAYNAKLARI"
        title="Veri kaynakları"
        description="Her web sitesi için ayrı kaynak ve platform bağlantısı oluşturun. Kayıtlı platform anahtarlarını yeniden kullanabilirsiniz."
        actions={
          writable && (
            <button className="button primary" onClick={() => setEditing('new')}>
              <Plus size={17} />
              Veri kaynağı ekle
            </button>
          )
        }
      />
      <ErrorBox message={error} />
      <div className="info-strip">
        <Globe2 size={18} />
        <p>
          Web olaylarının adresi, burada tanımladığınız siteyle eşleşir. Alt alan adları için ayrı kaynak
          oluşturun.
        </p>
      </div>
      <section className="panel">
        <div className="panel-head">
          <h2>
            <Database size={18} />
            Tanımlı kaynaklar
          </h2>
          <span className="count-label">{data?.length || 0} KAYNAK</span>
        </div>
        {loading && !data ? (
          <Loading />
        ) : data?.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Kaynak</th>
                  <th>Site adresi</th>
                  <th>Durum</th>
                  <th>Oluşturuldu</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.map((source) => (
                  <tr key={source.id}>
                    <td>
                      <div className="name-with-icon">
                        <div className="list-icon">
                          <Globe2 size={18} />
                        </div>
                        <div>
                          <strong>{source.name}</strong>
                          <small className="mono">{source.id.slice(0, 8)}</small>
                        </div>
                      </div>
                    </td>
                    <td>{source.website_url}</td>
                    <td>
                      <Badge tone={source.active ? 'success' : 'warning'}>
                        {source.active ? 'Etkin' : 'Duraklatıldı'}
                      </Badge>
                    </td>
                    <td>{date(source.created_at)}</td>
                    <td>
                      {writable && (
                        <button className="button small" onClick={() => setEditing(source)}>
                          <Edit3 size={14} />
                          Düzenle
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="İlk veri kaynağınızı ekleyin"
            description="Bağlamak istediğiniz web sitesinin adını ve adresini girerek başlayın."
            action={
              writable && (
                <button className="button" onClick={() => setEditing('new')}>
                  <Plus size={15} />
                  Kaynak oluştur
                </button>
              )
            }
          />
        )}
      </section>
      {editing && (
        <SourceForm
          source={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </>
  );
}
function SourceForm({
  source,
  onClose,
  onSaved,
}: {
  source?: Source;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData(e.currentTarget);
    try {
      await api('admin/sources' + (source ? '/' + source.id : ''), {
        method: source ? 'PATCH' : 'POST',
        body: { name: f.get('name'), website_url: f.get('website_url'), active: f.get('active') === 'on' },
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={source ? 'Veri kaynağını düzenle' : 'Yeni veri kaynağı'} onClose={onClose}>
      <form onSubmit={save}>
        <ErrorBox message={error} />
        <Field label="Kaynak adı">
          <input
            name="name"
            required
            maxLength={100}
            defaultValue={source?.name}
            placeholder="Örn. Ana web sitesi"
            autoFocus
          />
        </Field>
        <Field label="Web sitesi adresi" hint="Tam alan adını girin. Örn. https://sirketiniz.com">
          <input
            name="website_url"
            type="url"
            required
            defaultValue={source?.website_url}
            placeholder="https://"
          />
        </Field>
        <label className="checkbox">
          <input type="checkbox" name="active" defaultChecked={source ? !!source.active : true} />
          <span>Veri kaynağı etkin</span>
        </label>
        <p className="form-note">
          Duraklatılan kaynak yeni olay kabul etmez. Kuyruktaki olaylar bağlantı tekrar açılana kadar bekler.
        </p>
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>
            Vazgeç
          </button>
          <Submit busy={busy} />
        </div>
      </form>
    </Modal>
  );
}

export function Connections({ writable }: { writable: boolean }) {
  const connections = useResource<Connection[]>('admin/connections');
  const sources = useResource<Source[]>('admin/sources');
  const [editing, setEditing] = useState<Connection | 'new' | null>(null);
  const [newProvider, setNewProvider] = useState('meta');
  return (
    <>
      <PageTitle
        eyebrow="BAĞLANTILAR / PLATFORMLAR"
        title="Platform bağlantıları"
        description="Dönüşüm verilerinizi doğru reklam hesabına ulaştırın."
        actions={
          writable && (
            <div className="actions"><Select aria-label="Eklenecek platform" value={newProvider} onChange={event => setNewProvider(event.target.value)}><option value="meta">Meta</option><option value="linkedin">LinkedIn</option><option value="google">Google Ads</option></Select><button
              className="button primary"
              onClick={() => setEditing('new')}
            >
              <Plus size={17} />
              Bağlantı ekle
            </button></div>
          )
        }
      />
      <ErrorBox message={connections.error || sources.error} />
      <div className="provider-grid">
        {providers.map((provider) => (
          <div className={`provider-card ${provider.available ? 'available' : ''}`} key={provider.id}>
            <div className={`platform-logo ${provider.id}`}>
              {provider.id === 'meta' ? '∞' : provider.id === 'linkedin' ? 'in' : 'G'}
            </div>
            <div>
              <h3>{provider.name}</h3>
              <p>{provider.description}</p>
              {provider.id === 'google' && <a className="text-link" href="#conversions-google-guide">API kurulum kılavuzu</a>}
            </div>
            <Badge tone={provider.available ? 'success' : 'muted'}>
              {provider.available ? 'Kullanılabilir' : 'Yakında'}
            </Badge>
          </div>
        ))}
      </div>
      <section className="panel">
        <div className="panel-head">
          <h2>
            <Link2 size={18} />
            Bağlantılarınız
          </h2>
          <span className="count-label">{connections.data?.length || 0} BAĞLANTI</span>
        </div>
        {connections.loading && !connections.data ? (
          <Loading />
        ) : connections.data?.length ? (
          <div className="connection-list">
            {connections.data.map((conn) => (
              <div className="connection-item" key={conn.id}>
                <div className={`platform-logo ${conn.provider}`}>{conn.provider === 'google' ? 'G' : conn.provider === 'linkedin' ? 'in' : '∞'}</div>
                <div className="connection-main">
                  <h3>
                    {conn.provider === 'google' ? 'Google Ads' : conn.provider === 'linkedin' ? 'LinkedIn' : 'Meta'} <span>/ {conn.source_name}</span>
                  </h3>
                  <div className="connection-meta">
                    <span>
                      {conn.provider !== 'meta' ? 'HESAP' : 'PIXEL'} <code>{conn.dataset_id}</code>
                    </span>
                    <span>{conn.api_version}</span>
                    <span>
                      <KeyRound size={12} />
                      {conn.key_name || 'Platform anahtarı'}{conn.key_active === 0 ? ' · Duraklatıldı' : ''}
                    </span>
                  </div>
                  <p className="connection-traffic">{conn.last_live_event ? `Son canlı olay: ${date(conn.last_live_event)}` : 'Henüz canlı olay alınmadı. Sitenizin sunucu bağlantısını tamamlayın.'}</p>
                  {conn.provider === 'linkedin' && <p className="connection-traffic">{conn.mappings?.map(mapping => `${mapping.event_name} → ${mapping.conversion_id}`).join(' · ')}</p>}
                  {conn.provider === 'google' && <p className="connection-traffic">{conn.google_mappings?.map(mapping => `${mapping.event_name} → ${mapping.conversion_id} (${mapping.mode === 'leads' ? 'Lead' : 'Web'})`).join(' · ')}</p>}
                </div>
                <div className="connection-badges">
                  <Badge tone={conn.active ? 'success' : 'warning'}>
                    {conn.active ? 'Etkin' : 'Duraklatıldı'}
                  </Badge>
                  <Badge tone={conn.test_mode ? 'warning' : 'blue'}>
                    {conn.test_mode ? 'Test modu' : 'Canlı gönderim'}
                  </Badge>
                </div>
                {writable && (
                  <button className="button small" onClick={() => setEditing(conn)}>
                    <Edit3 size={14} />
                    Düzenle
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <Empty
            title="İlk platform bağlantınızı oluşturun"
            description="Platform seçin, sitenizi ve kayıtlı anahtarınızı bağlayın."
            action={
              writable && (
                <button className="button" onClick={() => setEditing('new')}>
                  Bağlantı ekle
                  <ArrowRight size={15} />
                </button>
              )
            }
          />
        )}
      </section>
      <div className="info-strip">
        <ShieldCheck size={18} />
        <p>
          Anahtarlar ve dönüşüm hedefleri Genel Ayarlar altında ilgili platformda saklanır. Canlı gönderim modu, siteden olay
          geldiğini göstermez; son olay zamanı bağlantının altında görünür.
        </p>
      </div>
      {editing && sources.data && (
        (editing === 'new' ? newProvider : editing.provider) === 'google' ? <GoogleConnectionForm connection={editing === 'new' ? undefined : editing} sources={sources.data} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); connections.reload(); }} /> : (editing === 'new' ? newProvider : editing.provider) === 'linkedin' ? <LinkedInConnectionForm
          connection={editing === 'new' ? undefined : editing} sources={sources.data} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); connections.reload(); }} /> : <ConnectionForm
          connection={editing === 'new' ? undefined : editing}
          sources={sources.data}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            connections.reload();
            sources.reload();
          }}
        />
      )}
    </>
  );
}
function ConnectionForm({
  connection,
  sources,
  onClose,
  onSaved,
}: {
  connection?: Connection;
  sources: Source[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [test, setTest] = useState(connection ? !!connection.test_mode : true),
    [sourceChoice, setSourceChoice] = useState(connection?.source_id || sources[0]?.id || 'new'),
    [pixelChoice, setPixelChoice] = useState(connection?.dataset_id || ''),
    [keyChoice, setKeyChoice] = useState(connection?.meta_key_id || '');
  const keys = useResource<MetaKey[]>('admin/meta/keys');
  const pixels = useResource<MetaPixel[]>('admin/meta/pixels');
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData(e.currentTarget);
    const body = {
      ...(sourceChoice === 'new' ? { source: { name: f.get('source_name'), website_url: f.get('website_url') } } : { source_id: sourceChoice }),
      provider: 'meta',
      dataset_id: pixelChoice === 'new' ? f.get('dataset_id') : pixelChoice,
      api_version: f.get('api_version'),
      test_mode: test,
      test_event_code: f.get('test_event_code'),
      active: f.get('active') === 'on',
      ...(keyChoice === 'new' ? { access_token: f.get('access_token'), key_name: f.get('key_name') } : { meta_key_id: keyChoice }),
      ...(pixelChoice === 'new' ? { pixel_name: f.get('pixel_name') } : {}),
    };
    try {
      await api('admin/connections' + (connection ? '/' + connection.id : ''), {
        method: connection ? 'PATCH' : 'POST',
        body,
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={connection ? 'Meta bağlantısını düzenle' : 'Meta bağlantısı oluştur'} onClose={onClose}>
      <form onSubmit={save}>
        <ErrorBox message={error || keys.error || pixels.error} />
        <Field label="Web sitesi seç">
          <Select
            name="source_id"
            value={sourceChoice}
            onChange={event => setSourceChoice(event.target.value)}
            disabled={!!connection}
            required
          >
            {sources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.name} · {source.website_url}
              </option>
            ))}
            <option value="new">+ Web sitesini elle gir</option>
          </Select>
        </Field>
        {sourceChoice === 'new' && <div className="form-grid">
          <Field label="Site adı"><input name="source_name" required maxLength={100} placeholder="Örn. Example store App" /></Field>
          <Field label="Web sitesi adresi"><input name="website_url" type="url" required placeholder="https://shop.example" /></Field>
        </div>}
        <Field label="Pixel seç" hint="Kayıtlı pikseller: Genel Ayarlar → Meta → Pikseller.">
          <Select required value={pixelChoice} disabled={!!connection || pixels.loading} onChange={e => setPixelChoice(e.target.value)}>
            <option value="">Pixel seçin</option>
            {pixels.data?.map(pixel => <option key={pixel.id} value={pixel.id}>{pixel.name} · {pixel.id}</option>)}
            <option value="new">+ Yeni Pixel’i elle gir ve kaydet</option>
          </Select>
        </Field>
        {pixelChoice === 'new' && <div className="form-grid">
          <Field label="Pixel adı"><input name="pixel_name" required maxLength={100} placeholder="Örn. Example store Pixel" /></Field>
          <Field label="Pixel / Dataset ID"><input name="dataset_id" required pattern="[0-9]{5,30}" maxLength={30} /></Field>
        </div>}
        <Field label="Anahtar seç" hint="Kayıtlı token’ı tekrar girmeniz gerekmez.">
          <Select required value={keyChoice} disabled={keys.loading} onChange={e => setKeyChoice(e.target.value)}>
            <option value="">Anahtar seçin</option>
            {keys.data?.map(key => <option key={key.id} value={key.id} disabled={!key.active}>{key.name}{!key.active ? ' · Duraklatıldı' : ''}</option>)}
            <option value="new">+ Yeni anahtar gir ve kaydet</option>
          </Select>
        </Field>
        {keyChoice === 'new' && <>
          <Field label="Anahtar adı"><input name="key_name" required maxLength={100} placeholder="Örn. Example store Meta anahtarı" /></Field>
          <Field label="Meta erişim token’ı"><input name="access_token" type="password" required minLength={20} maxLength={4096} autoComplete="new-password" placeholder="Meta token’ınızı yapıştırın" /></Field>
        </>}
        <Field label="Graph API sürümü"><input name="api_version" required pattern="v[0-9]{2,3}\.0" defaultValue={connection?.api_version || 'v26.0'} /></Field>
        <div className="mode-switch">
          <label className="checkbox">
            <input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} />
            <span>Test modu</span>
          </label>
          <p>
            {test
              ? 'Olaylar Meta Test Events ekranına gönderilir.'
              : 'Yeni gelen olaylar canlı veri olarak Meta’ya gönderilecek.'}
          </p>
        </div>
        <Field label={`Test Events kodu${test ? '' : ' (test aracı için isteğe bağlı)'}`}>
          <input
            name="test_event_code"
            required={test}
            maxLength={100}
            defaultValue={connection?.test_event_code || ''}
            placeholder="TEST12345"
          />
        </Field>
        <label className="checkbox">
          <input type="checkbox" name="active" defaultChecked={connection ? !!connection.active : true} />
          <span>Bağlantı etkin</span>
        </label>
        <div className="form-actions">
          <button className="button" type="button" onClick={onClose}>
            Vazgeç
          </button>
          <Submit busy={busy} />
        </div>
      </form>
    </Modal>
  );
}
