import { Select } from "../../../ui/WorkspaceSelect";
import { useState, type FormEvent } from 'react';
import { Edit3, KeyRound, Plus, RefreshCw, ScanLine, ShieldCheck, Trash2 } from 'lucide-react';
import type { Connection, LinkedInConversion, LinkedInKey, LinkedInMapping, Source } from '../../shared/contracts';
import { api, useResource } from '../api';
import { Badge, date, Empty, ErrorBox, Field, Loading, Modal, PageTitle, Submit } from '../ui';

export default function LinkedInAssets({ kind, writable }: { kind: 'keys' | 'conversions'; writable: boolean }) {
  const keys = useResource<LinkedInKey[]>('admin/linkedin/keys');
  const conversions = useResource<LinkedInConversion[]>('admin/linkedin/conversions');
  const [editing, setEditing] = useState<LinkedInKey | 'new' | null>(null);
  const [selected, setSelected] = useState(''), [busy, setBusy] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const isKeys = kind === 'keys';
  async function sync(id: string) {
    setBusy(id); setError(''); setNotice('');
    try {
      const result = await api<{ imported: number; enabled: number }>(`admin/linkedin/keys/${id}/sync`, { method: 'POST' });
      setNotice(`${result.imported} Direct API dönüşümü alındı; ${result.enabled} kural etkin. Bu kontrol dönüşüm olayı göndermez.`);
      keys.reload(); conversions.reload();
    } catch (err) { setError((err as Error).message); } finally { setBusy(''); }
  }
  return <>
    <PageTitle eyebrow={`GENEL AYARLAR / LINKEDIN / ${isKeys ? 'ANAHTARLAR' : 'DÖNÜŞÜMLER'}`}
      title={isKeys ? 'LinkedIn anahtarları' : 'LinkedIn dönüşümleri'}
      description={isKeys ? 'Direct API erişim anahtarınızı bir kez kaydedin, sitelerinizde seçerek kullanın.' : 'Reklam hesabınızdaki Direct API kurallarını olay adlarıyla eşleştirin.'}
      actions={isKeys && writable && <button className="button primary" onClick={() => setEditing('new')}><Plus size={17} />Anahtar ekle</button>} />
    <nav className="meta-tabs" aria-label="LinkedIn ayarları">
      <a href="#linkedin-keys" className={`button ${isKeys ? 'primary' : ''}`}><KeyRound size={16} />Anahtarlar</a>
      <a href="#linkedin-conversions" className={`button ${!isKeys ? 'primary' : ''}`}><ScanLine size={16} />Dönüşümler</a>
    </nav>
    <ErrorBox message={error || keys.error || conversions.error} />
    {notice && <div className="notice success" role="status">{notice}</div>}
    {!isKeys && !!keys.data?.length && <section className="panel panel-body">
      <div className="actions"><Select aria-label="Kuralları alınacak LinkedIn anahtarı" value={selected || keys.data[0].id} onChange={event => setSelected(event.target.value)}>
        {keys.data.map(key => <option key={key.id} value={key.id}>{key.name} · {key.account_id}</option>)}
      </Select>{writable && <button className="button" disabled={!!busy} onClick={() => sync(selected || keys.data![0].id)}><RefreshCw size={16} />Kuralları yenile</button>}</div>
    </section>}
    <section className="panel">
      <div className="panel-head"><h2>{isKeys ? 'Kayıtlı anahtarlar' : 'Direct API dönüşüm kuralları'}</h2></div>
      {keys.loading && !keys.data ? <Loading /> : isKeys ? keys.data?.length ? <div className="table-scroll"><table>
        <thead><tr><th>Ad</th><th>Reklam hesabı</th><th>Durum</th><th>Bağlantı</th><th>Son kontrol</th><th /></tr></thead>
        <tbody>{keys.data.map(key => <tr key={key.id}><td><strong>{key.name}</strong><small>API {key.api_version}</small></td><td className="mono">{key.account_id}</td>
          <td><Badge tone={key.active ? 'success' : 'warning'}>{key.active ? 'Etkin · Şifreli' : 'Duraklatıldı'}</Badge></td><td>{key.connections} site</td><td>{date(key.synced_at)}</td>
          <td>{writable && <div className="actions"><button className="button small" disabled={!!busy} onClick={() => sync(key.id)}><RefreshCw size={14} />Doğrula</button><button className="button small" onClick={() => setEditing(key)}><Edit3 size={14} />Düzenle</button></div>}</td></tr>)}</tbody>
      </table></div> : <Empty title="LinkedIn hesabınızı bağlayın" description="Campaign Manager → Direct API → Generate access token ile oluşturduğunuz anahtarı ve reklam hesabı kimliğini ekleyin. Anahtar burada şifreli saklanır." />
      : conversions.loading && !conversions.data ? <Loading /> : conversions.data?.length ? <div className="table-scroll"><table>
        <thead><tr><th>Dönüşüm</th><th>Conversion ID</th><th>Tür</th><th>Anahtar / hesap</th><th>Durum</th></tr></thead>
        <tbody>{conversions.data.map(rule => <tr key={rule.key_id + ':' + rule.id}><td><strong>{rule.name}</strong></td><td className="mono">{rule.id}</td><td>{rule.conversion_type}</td><td>{rule.key_name}<small>{rule.account_id}</small></td><td><Badge tone={rule.enabled ? 'success' : 'warning'}>{rule.enabled ? 'Etkin' : 'Duraklatıldı / kaldırıldı'}</Badge></td></tr>)}</tbody>
      </table></div> : <Empty title="Henüz Direct API dönüşümü yok" description="Önce anahtarınızı ekleyin. LinkedIn Campaign Manager → Conversion Tracking bölümünde Conversions API dönüşümü oluşturup reklam setlerine atayın; ardından kuralları yenileyin." action={<a className="button" href="#linkedin-keys">Anahtarlara git</a>} />}
    </section>
    <div className="info-strip"><ShieldCheck size={18} /><p>Anahtar tekrar gösterilmez. Doğrula / Kuralları yenile yalnızca hesabı okur. LinkedIn gönderimleri gerçek dönüşümdür; olayın reklamla eşleşmesi ve rapora yansıması ayrıca LinkedIn tarafından değerlendirilir.</p></div>
    <div className="actions"><a className="button" href="#connections">Platform bağlantıları</a><a className="text-link" href="https://www.linkedin.com/campaignmanager/" target="_blank" rel="noreferrer">LinkedIn Campaign Manager ↗</a></div>
    {editing && <LinkedInKeyForm item={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); keys.reload(); conversions.reload(); }} />}
  </>;
}

function LinkedInKeyForm({ item, onClose, onSaved }: { item?: LinkedInKey; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const form = new FormData(event.currentTarget);
    try {
      await api('admin/linkedin/keys' + (item ? '/' + item.id : ''), { method: item ? 'PATCH' : 'POST', body: {
        name: form.get('name'), account_id: item?.account_id || form.get('account_id'), api_version: form.get('api_version'), active: form.get('active') === 'on',
        ...(form.get('access_token') ? { access_token: form.get('access_token') } : {}),
      } }); onSaved();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return <Modal title={item ? 'LinkedIn anahtarını düzenle' : 'LinkedIn anahtarı ekle'} onClose={onClose}><form onSubmit={save}>
    <ErrorBox message={error} />
    <Field label="Anahtar adı"><input name="name" required maxLength={100} defaultValue={item?.name} placeholder="Örn. Example store LinkedIn" autoFocus /></Field>
    <Field label="Reklam hesabı ID" hint="Campaign Manager adresindeki /accounts/ sonrasında yer alan sayı. Insight Tag Partner ID ile aynı değildir."><input name="account_id" required pattern="[0-9]{1,30}" maxLength={30} defaultValue={item?.account_id} disabled={!!item} placeholder="100000001" /></Field>
    <Field label={item ? 'Yeni erişim anahtarı (isteğe bağlı)' : 'LinkedIn erişim anahtarı'} hint={item ? 'Boş bırakırsanız mevcut anahtar korunur. Yenileme tüm bağlı sitelere uygulanır.' : 'Direct API ekranındaki Generate access token ile oluşturduğunuz anahtarı yapıştırın.'}>
      <input name="access_token" type="password" autoComplete="new-password" minLength={20} maxLength={4096} required={!item} />
    </Field>
    <Field label="LinkedIn API sürümü"><input name="api_version" required pattern="20[0-9]{2}(0[1-9]|1[0-2])" defaultValue={item?.api_version || '202609'} /></Field>
    <label className="checkbox"><input name="active" type="checkbox" defaultChecked={item ? !!item.active : true} /><span>Anahtar etkin</span></label>
    <p className="form-note">Yeni anahtar LinkedIn hesabında doğrulanır ve Direct API kuralları alınır. Kaydetmek dönüşüm olayı göndermez.</p>
    <div className="form-actions"><button type="button" className="button" onClick={onClose}>Vazgeç</button><Submit busy={busy} /></div>
  </form></Modal>;
}

export function LinkedInConnectionForm({ connection, sources, onClose, onSaved }: { connection?: Connection; sources: Source[]; onClose: () => void; onSaved: () => void }) {
  const keys = useResource<LinkedInKey[]>('admin/linkedin/keys'), rules = useResource<LinkedInConversion[]>('admin/linkedin/conversions');
  const [keyId, setKeyId] = useState(connection?.linkedin_key_id || ''), [sourceId, setSourceId] = useState(connection?.source_id || '');
  const [mappings, setMappings] = useState<LinkedInMapping[]>(connection?.mappings || [{ event_name: 'CompleteRegistration', conversion_id: '' }]);
  const [active, setActive] = useState(!!connection?.active), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const availableRules = rules.data?.filter(rule => rule.key_id === keyId) || [];
  function update(index: number, changes: Partial<LinkedInMapping>) { setMappings(items => items.map((item, n) => n === index ? { ...item, ...changes } : item)); }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { await api('admin/linkedin/connections' + (connection ? '/' + connection.id : ''), { method: connection ? 'PATCH' : 'POST', body: { source_id: sourceId, linkedin_key_id: keyId, mappings, active } }); onSaved(); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return <Modal title={`LinkedIn bağlantısı ${connection ? 'düzenle' : 'ekle'}`} onClose={onClose} wide><form onSubmit={save}>
    <ErrorBox message={error || keys.error || rules.error} />
    <div className="form-grid"><Field label="Web sitesi seç"><Select value={sourceId} onChange={event => setSourceId(event.target.value)} required disabled={!!connection}>
      <option value="">Site seçin</option>{sources.map(source => <option key={source.id} value={source.id}>{source.name} · {source.website_url}</option>)}
    </Select></Field><Field label="LinkedIn anahtarı seç"><Select value={keyId} onChange={event => { setKeyId(event.target.value); setMappings(items => items.map(item => ({ ...item, conversion_id: '' }))); }} required>
      <option value="">Anahtar seçin</option>{keys.data?.map(key => <option key={key.id} value={key.id}>{key.name} · {key.account_id}{key.active ? '' : ' · Duraklatıldı'}</option>)}
    </Select></Field></div>
    <p className="form-note">Siteyi Veri Kaynakları’nda; anahtarı ve Direct API kurallarını Genel Ayarlar → LinkedIn bölümünde kaydedin.</p>
    <datalist id="linkedin-event-names">{['CompleteRegistration', 'Lead', 'Purchase', 'StartTrial', 'PageView', 'ViewContent', 'Contact', 'AppTransition'].map(name => <option key={name} value={name} />)}</datalist>
    {mappings.map((mapping, index) => <div className="linkedin-mapping" key={index}>
      <Field label={`Olay adı ${index + 1}`}><input value={mapping.event_name} onChange={event => update(index, { event_name: event.target.value })} list="linkedin-event-names" pattern="[A-Za-z][A-Za-z0-9_]{0,99}" required /></Field>
      <Field label={`Dönüşüm kuralı ${index + 1}`}><Select value={mapping.conversion_id} onChange={event => update(index, { conversion_id: event.target.value })} required>
        <option value="">Dönüşüm seçin</option>{availableRules.map(rule => <option key={rule.id} value={rule.id}>{rule.name} · {rule.id}{rule.enabled ? '' : ' · Duraklatıldı'}</option>)}
      </Select></Field><button className="icon-button" type="button" disabled={mappings.length === 1} aria-label={`Eşleştirme ${index + 1} kaldır`} onClick={() => setMappings(items => items.filter((_, n) => n !== index))}><Trash2 size={16} /></button>
    </div>)}
    <button className="button small" type="button" disabled={mappings.length >= 50} onClick={() => setMappings(items => [...items, { event_name: '', conversion_id: '' }])}><Plus size={15} />Olay eşleştirmesi ekle</button>
    <label className="checkbox consent"><input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} /><span>Canlı gönderimi etkinleştir</span></label>
    <p className="form-note">Yalnızca LinkedIn hedefiyle gönderilen ve eşleştirilen olaylar iletilir. Meta olayları otomatik kopyalanmaz. Sunucu isteğinde provider: "linkedin" kullanın. Aynı dönüşümü Insight Tag ile de gönderiyorsanız aynı eventId değerini koruyun.</p>
    <div className="form-actions"><button type="button" className="button" onClick={onClose}>Vazgeç</button><Submit busy={busy} disabled={!sources.length || !keys.data?.length} /></div>
  </form></Modal>;
}
