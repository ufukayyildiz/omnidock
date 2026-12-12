import { Select } from "../../../ui/WorkspaceSelect";
import { useState, type FormEvent } from 'react';
import { BookOpen, Edit3, KeyRound, Plus, RefreshCw, ScanLine, ShieldCheck, Trash2 } from 'lucide-react';
import type {
  Connection,
  GoogleConversion,
  GoogleKey,
  GoogleMapping,
  Source,
} from '../../shared/contracts';
import { api, useResource } from '../api';
import { Badge, date, Empty, ErrorBox, Field, Loading, Modal, PageTitle, Submit } from '../ui';

export default function GoogleAssets({
  kind,
  writable,
}: {
  kind: 'keys' | 'conversions';
  writable: boolean;
}) {
  const keys = useResource<GoogleKey[]>('admin/google/keys'),
    conversions = useResource<GoogleConversion[]>('admin/google/conversions');
  const [editing, setEditing] = useState<GoogleKey | 'new' | null>(null),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const isKeys = kind === 'keys';
  async function sync(id: string) {
    setBusy(id);
    setError('');
    setNotice('');
    try {
      const result = await api<{ imported: number; enabled: number }>(`admin/google/keys/${id}/sync`, {
        method: 'POST',
      });
      setNotice(`${result.imported} dönüşüm alındı; ${result.enabled} etkin. Bu kontrol dönüşüm göndermez.`);
      keys.reload();
      conversions.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy('');
    }
  }
  return (
    <>
      <PageTitle
        eyebrow={`GENEL AYARLAR / GOOGLE ADS / ${isKeys ? 'ANAHTARLAR' : 'DÖNÜŞÜMLER'}`}
        title={isKeys ? 'Google Ads anahtarları' : 'Google Ads dönüşümleri'}
        description={
          isKeys
            ? 'Google hesabınızı bir kez kaydedin, sitelerinizde seçerek kullanın.'
            : 'Web ve lead dönüşümlerini hesabınızdan alın ve olaylarınızla eşleştirin.'
        }
        actions={
          isKeys &&
          writable && (
            <button className="button primary" onClick={() => setEditing('new')}>
              <Plus size={17} />
              Anahtar ekle
            </button>
          )
        }
      />
      <nav className="meta-tabs" aria-label="Google Ads ayarları">
        <a href="#google-keys" className={`button ${isKeys ? 'primary' : ''}`}>
          <KeyRound size={16} />
          Anahtarlar
        </a>
        <a href="#google-conversions" className={`button ${!isKeys ? 'primary' : ''}`}>
          <ScanLine size={16} />
          Dönüşümler
        </a>
        <a href="#conversions-google-guide" className="button">
          <BookOpen size={16} />
          API kılavuzu
        </a>
      </nav>
      <ErrorBox message={error || keys.error || conversions.error} />
      {notice && (
        <div className="notice success" role="status">
          {notice}
        </div>
      )}
      <section className="panel">
        <div className="panel-head">
          <h2>{isKeys ? 'Kayıtlı hesap anahtarları' : 'Google dönüşüm hedefleri'}</h2>
        </div>
        {keys.loading && !keys.data ? (
          <Loading />
        ) : isKeys ? (
          keys.data?.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Ad / hesap</th>
                    <th>Dönüşüm hesabı</th>
                    <th>Durum</th>
                    <th>Veri ayarları</th>
                    <th>Son kontrol</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {keys.data.map((key) => (
                    <tr key={key.id}>
                      <td>
                        <strong>{key.name}</strong>
                        <small>
                          {key.account_id} · {key.connections} site
                        </small>
                      </td>
                      <td className="mono">{key.conversion_customer_id}</td>
                      <td>
                        <Badge tone={key.active ? 'success' : 'warning'}>
                          {key.active ? 'Etkin · Şifreli' : 'Duraklatıldı'}
                        </Badge>
                      </td>
                      <td>
                        <small>Veri şartları: {key.customer_data_terms ? 'Kabul edildi' : 'Eksik'}</small>
                        <small>Enhanced leads: {key.enhanced_leads_enabled ? 'Açık' : 'Kapalı'}</small>
                      </td>
                      <td>{date(key.synced_at)}</td>
                      <td>
                        {writable && (
                          <div className="actions">
                            <button className="button small" disabled={!!busy} onClick={() => sync(key.id)}>
                              <RefreshCw size={14} />
                              Doğrula
                            </button>
                            <button className="button small" onClick={() => setEditing(key)}>
                              <Edit3 size={14} />
                              Düzenle
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="Google Ads hesabınızı bağlayın"
              description="OAuth bilgilerinizi ve reklam hesabınızı ekleyin. Hesap izinleri doğrulanır, dönüşümler alınır ve bilgiler şifreli saklanır."
            />
          )
        ) : conversions.loading && !conversions.data ? (
          <Loading />
        ) : conversions.data?.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Dönüşüm</th>
                  <th>Conversion ID</th>
                  <th>Yöntem</th>
                  <th>Hesap</th>
                  <th>Durum</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {conversions.data.map((rule) => (
                  <tr key={rule.key_id + ':' + rule.id}>
                    <td>
                      <strong>{rule.name}</strong>
                      <small>{rule.category}</small>
                    </td>
                    <td className="mono">{rule.id}</td>
                    <td>
                      {rule.conversion_type === 'WEBPAGE'
                        ? 'Web · Enhanced conversions'
                        : 'Lead · Data Manager'}
                      <small>
                        {rule.conversion_type === 'WEBPAGE'
                          ? 'Google Ads’te web güçlendirmeyi açın'
                          : 'Tıklama + müşteri verisi'}
                      </small>
                    </td>
                    <td>
                      {rule.key_name}
                      <small>{rule.account_id}</small>
                    </td>
                    <td>
                      <Badge tone={rule.enabled ? 'success' : 'warning'}>
                        {rule.enabled ? 'Etkin' : 'Duraklatıldı / kaldırıldı'}
                      </Badge>
                    </td>
                    <td>
                      {writable && (
                        <button className="button small" disabled={!!busy} onClick={() => sync(rule.key_id)}>
                          <RefreshCw size={14} />
                          Yenile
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
            title="Henüz Google dönüşümü yok"
            description="Önce anahtarınızı ekleyin. Google Ads’te bir web veya tıklamadan içe aktarma dönüşümü oluşturun; ardından hesabı yenileyin."
            action={
              <a className="button" href="#google-keys">
                Anahtarlara git
              </a>
            }
          />
        )}
      </section>
      <div className="info-strip">
        <ShieldCheck size={18} />
        <p>
          Web güçlendirmesi, Google tag’in gönderdiği aynı transaction_id ile 24 saat içinde eşleşir. Lead
          gönderiminde Data Manager kullanılır. Değer güncelleme ve iptal, orijinal dönüşümün order_id
          değeriyle yapılır. Google’ın işleme sonucu olay kayıtlarında izlenir.
        </p>
      </div>
      <div className="actions">
        <a className="button" href="#connections">
          Platform bağlantıları
        </a>
        <a className="button" href="#conversions-google-guide">
          Kurulum rehberi
        </a>
        <a className="text-link" href="https://ads.google.com/" target="_blank" rel="noreferrer">
          Google Ads ↗
        </a>
      </div>
      {editing && (
        <GoogleKeyForm
          item={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            keys.reload();
            conversions.reload();
          }}
        />
      )}
    </>
  );
}
function GoogleKeyForm({
  item,
  onClose,
  onSaved,
}: {
  item?: GoogleKey;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [replace, setReplace] = useState(!item);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const form = new FormData(event.currentTarget);
    try {
      await api('admin/google/keys' + (item ? '/' + item.id : ''), {
        method: item ? 'PATCH' : 'POST',
        body: {
          name: form.get('name'),
          account_id: item?.account_id || form.get('account_id'),
          login_account_id: form.get('login_account_id') || null,
          api_version: form.get('api_version'),
          active: form.get('active') === 'on',
          ...(replace
            ? {
                credentials: {
                  client_id: form.get('client_id'),
                  client_secret: form.get('client_secret'),
                  refresh_token: form.get('refresh_token'),
                },
              }
            : {}),
        },
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={item ? 'Google anahtarını düzenle' : 'Google Ads anahtarı ekle'} onClose={onClose}>
      <form onSubmit={save}>
        <ErrorBox message={error} />
        <Field label="Anahtar adı">
          <input
            name="name"
            required
            maxLength={100}
            defaultValue={item?.name}
            placeholder="Örn. Example store Google Ads"
            autoFocus
          />
        </Field>
        <Field
          label="Google Ads müşteri ID"
          hint="Reklam hesabının 10 haneli müşteri numarası; AW tag kimliği değildir."
        >
          <input
            name="account_id"
            required
            pattern="[0-9-]{10,12}"
            defaultValue={item?.account_id}
            disabled={!!item}
            placeholder="123-456-7890"
          />
        </Field>
        <Field
          label="Yönetici hesabı ID (isteğe bağlı)"
          hint="MCC üzerinden erişiyorsanız yönetici hesabını girin."
        >
          <input
            name="login_account_id"
            pattern="[0-9-]{10,12}"
            defaultValue={item?.login_account_id || ''}
          />
        </Field>
        {item && (
          <label className="checkbox">
            <input type="checkbox" checked={replace} onChange={(event) => setReplace(event.target.checked)} />
            <span>OAuth bilgilerini yenile</span>
          </label>
        )}
        {replace && (
          <>
            <Field label="OAuth Client ID">
              <input name="client_id" required minLength={10} maxLength={500} autoComplete="off" />
            </Field>
            <Field label="OAuth Client Secret">
              <input
                name="client_secret"
                type="password"
                required
                minLength={10}
                maxLength={4096}
                autoComplete="new-password"
              />
            </Field>
            <Field
              label="Refresh token"
              hint="adwords ve datamanager izinleriyle alınır. Access token otomatik yenilenir; Testing token’ı 7 günde sona erebilir."
            >
              <input
                name="refresh_token"
                type="password"
                required
                minLength={20}
                maxLength={4096}
                autoComplete="new-password"
              />
            </Field>
          </>
        )}
        <Field label="Google Ads API sürümü">
          <input name="api_version" required pattern="v[0-9]{2}" defaultValue={item?.api_version || 'v25'} />
        </Field>
        <label className="checkbox">
          <input name="active" type="checkbox" defaultChecked={item ? !!item.active : true} />
          <span>Anahtar etkin</span>
        </label>
        <p className="form-note">
          Google Cloud projesinde Google Ads API ve Data Manager API açık olmalı. Hesap doğrulaması dönüşüm
          göndermez. OAuth bilgileri tekrar gösterilmez; kayıtlı anahtarı her sitede seçebilirsiniz.
        </p>
        <p className="form-note">
          <a className="text-link" href="#conversions-google-guide">
            Client ID, Secret ve Refresh token nereden alınır? Ayrıntılı kurulum kılavuzu
          </a>
        </p>
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>
            Vazgeç
          </button>
          <Submit busy={busy}>Doğrula ve kaydet</Submit>
        </div>
      </form>
    </Modal>
  );
}

export function GoogleConnectionForm({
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
  const keys = useResource<GoogleKey[]>('admin/google/keys'),
    rules = useResource<GoogleConversion[]>('admin/google/conversions');
  const [source, setSource] = useState(connection?.source_id || sources[0]?.id || ''),
    [keyId, setKeyId] = useState(connection?.google_key_id || ''),
    [mappings, setMappings] = useState<GoogleMapping[]>(
      connection?.google_mappings || [
        { event_name: 'CompleteRegistration', conversion_id: '', mode: 'enhancement' },
      ],
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const form = new FormData(event.currentTarget);
    try {
      await api('admin/google/connections' + (connection ? '/' + connection.id : ''), {
        method: connection ? 'PATCH' : 'POST',
        body: { source_id: source, google_key_id: keyId, mappings, active: form.get('active') === 'on' },
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function update(index: number, value: Partial<GoogleMapping>) {
    setMappings((current) => current.map((mapping, i) => (i === index ? { ...mapping, ...value } : mapping)));
  }
  return (
    <Modal
      title={connection ? 'Google bağlantısını düzenle' : 'Google Ads bağlantısı oluştur'}
      onClose={onClose}
      wide
    >
      <form onSubmit={save}>
        <ErrorBox message={error || keys.error || rules.error} />
        <Field label="Web sitesi seç">
          <Select
            value={source}
            required
            disabled={!!connection}
            onChange={(event) => setSource(event.target.value)}
          >
            <option value="">Site seçin</option>
            {sources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.name} · {source.website_url}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Anahtar seç" hint="Genel Ayarlar → Google Ads → Anahtarlar altında bir kez kaydedin.">
          <Select
            value={keyId}
            required
            onChange={(event) => {
              setKeyId(event.target.value);
              setMappings((current) => current.map((mapping) => ({ ...mapping, conversion_id: '' })));
            }}
          >
            <option value="">Anahtar seçin</option>
            {keys.data?.map((key) => (
              <option key={key.id} value={key.id} disabled={!key.active}>
                {key.name} · {key.account_id}
              </option>
            ))}
          </Select>
        </Field>
        {mappings.map((mapping, index) => (
          <div className="google-mapping" key={index}>
            <Field label="Sitenizdeki olay">
              <input
                required
                pattern="[A-Za-z][A-Za-z0-9_]{0,99}"
                value={mapping.event_name}
                onChange={(event) => update(index, { event_name: event.target.value })}
              />
            </Field>
            <Field label="Gönderim yöntemi">
              <Select
                value={mapping.mode}
                onChange={(event) =>
                  update(index, { mode: event.target.value as GoogleMapping['mode'], conversion_id: '' })
                }
              >
                <option value="enhancement">Web · Mevcut tag dönüşümünü güçlendir</option>
                <option value="leads">Lead · Yeni dönüşümü içe aktar</option>
              </Select>
            </Field>
            <Field label="Dönüşüm seç">
              <Select
                required
                value={mapping.conversion_id}
                onChange={(event) => update(index, { conversion_id: event.target.value })}
              >
                <option value="">Dönüşüm seçin</option>
                {rules.data
                  ?.filter(
                    (rule) =>
                      rule.key_id === keyId &&
                      rule.conversion_type === (mapping.mode === 'leads' ? 'UPLOAD_CLICKS' : 'WEBPAGE'),
                  )
                  .map((rule) => (
                    <option key={rule.id} value={rule.id} disabled={!rule.enabled}>
                      {rule.name} · {rule.id}
                    </option>
                  ))}
              </Select>
            </Field>
            <button
              type="button"
              className="icon-button"
              aria-label="Eşleştirmeyi kaldır"
              disabled={mappings.length === 1}
              onClick={() => setMappings((current) => current.filter((_, i) => i !== index))}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="button small"
          disabled={mappings.length >= 50}
          onClick={() =>
            setMappings((current) => [...current, { event_name: '', conversion_id: '', mode: 'enhancement' }])
          }
        >
          <Plus size={14} />
          Olay eşleştirmesi ekle
        </button>
        <div className="info-strip">
          <ShieldCheck size={18} />
          <p>
            Kayıt shop.example üzerinde tamamlanıyorsa o siteye bağlantı oluşturun. Web yöntemi Google tag ile
            aynı transaction_id ister. Lead yöntemi için Google’da ayrı bir içe aktarma hedefi seçin; aynı
            kayıt için iki ayrı birincil dönüşüm oluşturmayın.
          </p>
        </div>
        <label className="checkbox">
          <input name="active" type="checkbox" defaultChecked={!!connection?.active} />
          <span>Gerçek dönüşüm gönderimini etkinleştir</span>
        </label>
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
