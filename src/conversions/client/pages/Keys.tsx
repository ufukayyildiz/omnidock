import { Select } from "../../../ui/WorkspaceSelect";
import { useState, type FormEvent } from 'react';
import { KeyRound, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type { ApiKey, Source } from '../../shared/contracts';
import { api, useResource } from '../api';
import { Badge, CopyButton, date, Empty, ErrorBox, Field, Loading, Modal, PageTitle, Submit } from '../ui';

export default function Keys({ writable }: { writable: boolean }) {
  const keys = useResource<ApiKey[]>('admin/keys'),
    sources = useResource<Source[]>('admin/sources');
  const [creating, setCreating] = useState(false),
    [revealed, setRevealed] = useState(''),
    [revoking, setRevoking] = useState<ApiKey | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData(e.currentTarget);
    try {
      const result = await api<{ token: string }>('admin/keys', {
        method: 'POST',
        body: {
          name: f.get('name'),
          source_id: f.get('source_id'),
          expires_days: Number(f.get('expires_days')),
        },
      });
      setCreating(false);
      setRevealed(result.token);
      keys.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function revoke() {
    if (!revoking) return;
    setBusy(true);
    setError('');
    try {
      await api('admin/keys/' + revoking.id, { method: 'DELETE' });
      setRevoking(null);
      keys.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="GELİŞTİRİCİ / ERİŞİM"
        title="API anahtarları"
        description="Sunucu entegrasyonlarınız için kaynağa özel erişim oluşturun."
        actions={
          writable && (
            <button
              className="button primary"
              disabled={!sources.data?.some((s) => s.active)}
              onClick={() => {
                setError('');
                setCreating(true);
              }}
            >
              <Plus size={17} />
              Anahtar oluştur
            </button>
          )
        }
      />
      <ErrorBox message={keys.error || sources.error || (!creating && !revoking ? error : '')} />
      <div className="info-strip">
        <ShieldCheck size={18} />
        <p>
          Anahtar yalnızca oluşturulduğunda gösterilir. Sunucunuzda secret olarak saklayın; tarayıcıya veya
          Pixel koduna eklemeyin.
        </p>
      </div>
      <section className="panel">
        <div className="panel-head">
          <h2>
            <KeyRound size={18} />
            Erişim anahtarları
          </h2>
        </div>
        {keys.loading && !keys.data ? (
          <Loading />
        ) : keys.data?.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Anahtar / kaynak</th>
                  <th>Önek</th>
                  <th>Durum</th>
                  <th>Son kullanım</th>
                  <th>Geçerlilik sonu</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {keys.data.map((key) => (
                  <tr key={key.id}>
                    <td>
                      <strong>{key.name}</strong>
                      <small>{key.source_name}</small>
                    </td>
                    <td className="mono">{key.prefix}…</td>
                    <td>
                      <Badge
                        tone={key.revoked_at || key.expires_at * 1000 <= Date.now() ? 'muted' : 'success'}
                      >
                        {key.revoked_at
                          ? 'İptal edildi'
                          : key.expires_at * 1000 <= Date.now()
                            ? 'Süresi doldu'
                            : 'Etkin'}
                      </Badge>
                    </td>
                    <td>{date(key.last_used_at)}</td>
                    <td>{date(key.expires_at)}</td>
                    <td>
                      {writable && !key.revoked_at && (
                        <button
                          className="button small danger-button"
                          onClick={() => {
                            setError('');
                            setRevoking(key);
                          }}
                        >
                          <Trash2 size={14} />
                          İptal et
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
            title="Henüz API anahtarı yok"
            description="Önce bir veri kaynağı ekleyin, ardından sunucunuz için bir anahtar oluşturun."
          />
        )}
      </section>
      {creating && (
        <Modal title="API anahtarı oluştur" onClose={() => setCreating(false)}>
          <form onSubmit={create}>
            <ErrorBox message={error} />
            <Field label="Anahtar adı">
              <input
                name="name"
                required
                minLength={2}
                maxLength={100}
                placeholder="Örn. Üretim sunucusu"
                autoFocus
              />
            </Field>
            <Field label="Veri kaynağı">
              <Select name="source_id" required>
                {sources.data
                  ?.filter((s) => s.active)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Geçerlilik süresi">
              <Select name="expires_days" defaultValue="90">
                <option value="30">30 gün</option>
                <option value="90">90 gün</option>
                <option value="180">180 gün</option>
                <option value="365">365 gün</option>
              </Select>
            </Field>
            <div className="form-actions">
              <Submit busy={busy}>Anahtarı oluştur</Submit>
            </div>
          </form>
        </Modal>
      )}
      {revealed && (
        <Modal title="Anahtarınız hazır" onClose={() => setRevealed('')}>
          <div className="notice warning">
            Bu anahtar bir daha gösterilmeyecek. Şimdi güvenli bir yere kaydedin.
          </div>
          <pre className="secret-value">{revealed}</pre>
          <CopyButton value={revealed} />
          <div className="form-actions">
            <button className="button primary" onClick={() => setRevealed('')}>
              Kaydettim, kapat
            </button>
          </div>
        </Modal>
      )}
      {revoking && (
        <Modal title="API anahtarını iptal et" onClose={() => setRevoking(null)}>
          <ErrorBox message={error} />
          <p>
            <strong>{revoking.name}</strong> anahtarını kullanan sunucular yeni olay gönderemeyecek. Kuyruğa
            alınmış olayların gönderimi devam eder.
          </p>
          <div className="form-actions">
            <button className="button" onClick={() => setRevoking(null)}>
              Vazgeç
            </button>
            <button className="button destructive" disabled={busy} onClick={revoke}>
              Anahtarı iptal et
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
