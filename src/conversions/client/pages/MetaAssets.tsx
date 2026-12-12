import { useState, type FormEvent } from 'react';
import { Edit3, KeyRound, Plus, ScanLine, ShieldCheck } from 'lucide-react';
import type { MetaKey, MetaPixel } from '../../shared/contracts';
import { api, useResource } from '../api';
import { Badge, date, Empty, ErrorBox, Field, Loading, Modal, PageTitle, Submit } from '../ui';

export default function MetaAssets({ kind, writable }: { kind: 'keys' | 'pixels'; writable: boolean }) {
  const keys = kind === 'keys';
  const resource = useResource<(MetaKey | MetaPixel)[]>('admin/meta/' + kind);
  const [editing, setEditing] = useState<MetaKey | MetaPixel | 'new' | null>(null);
  const Icon = keys ? KeyRound : ScanLine;
  return <>
    <PageTitle eyebrow={`GENEL AYARLAR / META / ${keys ? 'ANAHTARLAR' : 'PİKSELLER'}`}
      title={keys ? 'Meta anahtarları' : 'Meta pikselleri'}
      description={keys ? 'Token’ı bir kez kaydedin, web sitelerinizde seçerek kullanın.' : 'Pixel ID’lerinizi kaydedin, farklı siteleri aynı Pixel’e bağlayın.'}
      actions={writable && <button className="button primary" onClick={() => setEditing('new')}><Plus size={17} />{keys ? 'Anahtar ekle' : 'Pixel ekle'}</button>} />
    <div className="meta-tabs" aria-label="Meta ayarları">
      <a className={`button ${keys ? 'primary' : ''}`} href="#meta-keys"><KeyRound size={16} />Anahtarlar</a>
      <a className={`button ${!keys ? 'primary' : ''}`} href="#meta-pixels"><ScanLine size={16} />Pikseller</a>
    </div>
    <ErrorBox message={resource.error} />
    <section className="panel">
      <div className="panel-head"><h2><Icon size={18} />{keys ? 'Kayıtlı anahtarlar' : 'Kayıtlı pikseller'}</h2><span className="count-label">{resource.data?.length || 0} KAYIT</span></div>
      {resource.loading && !resource.data ? <Loading /> : resource.data?.length ? <div className="table-scroll"><table>
        <thead><tr><th>Ad</th><th>{keys ? 'Durum' : 'Pixel ID'}</th><th>Bağlantı</th><th>Güncellendi</th><th /></tr></thead>
        <tbody>{resource.data.map(item => <tr key={item.id}>
          <td><div className="name-with-icon"><div className="list-icon"><Icon size={18} /></div><strong>{item.name}</strong></div></td>
          <td>{'active' in item ? <Badge tone={item.active ? 'success' : 'warning'}>{item.active ? 'Etkin · Şifreli' : 'Duraklatıldı'}</Badge> : <code>{item.id}</code>}</td>
          <td>{item.connections} site</td><td>{date(item.updated_at)}</td>
          <td>{writable && <button className="button small" onClick={() => setEditing(item)}><Edit3 size={14} />Düzenle</button>}</td>
        </tr>)}</tbody>
      </table></div> : <Empty title={keys ? 'Henüz anahtar yok' : 'Henüz Pixel yok'} description="Burada kaydettiğiniz bilgiler bağlantı ekranında seçilebilir." />}
    </section>
    <div className="info-strip"><ShieldCheck size={18} /><p>{keys
      ? 'Token’lar şifreli saklanır ve tekrar gösterilmez. Burada yenilediğiniz anahtar, bağlı olduğu tüm sitelerde kullanılır. Anahtarı duraklatmak bu sitelerin Meta gönderimini durdurur.'
      : 'Aynı Pixel birden fazla sitede kullanılabilir. Bağlantı kurarken ilgili Pixel’e erişim izni olan Meta anahtarını seçin.'}</p></div>
    {editing && <AssetForm kind={kind} item={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); resource.reload(); }} />}
  </>;
}

function AssetForm({ kind, item, onClose, onSaved }: { kind: 'keys' | 'pixels'; item?: MetaKey | MetaPixel; onClose: () => void; onSaved: () => void }) {
  const keys = kind === 'keys';
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const form = new FormData(event.currentTarget);
    const body = keys ? { name: form.get('name'), active: form.get('active') === 'on', ...(form.get('access_token') ? { access_token: form.get('access_token') } : {}) }
      : { name: form.get('name'), id: item?.id || form.get('id') };
    try { await api('admin/meta/' + kind + (item ? '/' + item.id : ''), { method: item ? 'PATCH' : 'POST', body }); onSaved(); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return <Modal title={`${keys ? 'Meta anahtarı' : 'Meta Pixel'} ${item ? 'düzenle' : 'ekle'}`} onClose={onClose}>
    <form onSubmit={save}><ErrorBox message={error} />
      <Field label="Ad"><input name="name" required maxLength={100} defaultValue={item?.name} autoFocus placeholder={keys ? 'Örn. Example store Meta anahtarı' : 'Örn. Example store Pixel'} /></Field>
      {keys ? <>
        <Field label={item ? 'Yeni token (isteğe bağlı)' : 'Meta erişim token’ı'} hint={item ? 'Boş bırakırsanız mevcut token korunur. Yenileme tüm bağlı sitelere uygulanır.' : 'Meta Events Manager → Ayarlar → Conversions API erişim token’ı.'}>
          <input name="access_token" type="password" autoComplete="new-password" minLength={20} maxLength={4096} required={!item} placeholder={item ? 'Mevcut token korunuyor' : 'Token’ı yapıştırın'} />
        </Field>
        <label className="checkbox"><input name="active" type="checkbox" defaultChecked={item && 'active' in item ? !!item.active : true} /><span>Anahtar etkin</span></label>
        {item && <p className="form-note">Bu anahtarı {item.connections} site kullanıyor.</p>}
      </> : <Field label="Pixel / Dataset ID"><input name="id" required pattern="[0-9]{5,30}" maxLength={30} defaultValue={item?.id} disabled={!!item} placeholder="123456789012345" /></Field>}
      <div className="form-actions"><button type="button" className="button" onClick={onClose}>Vazgeç</button><Submit busy={busy} /></div>
    </form>
  </Modal>;
}
