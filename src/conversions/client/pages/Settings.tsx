import { Select } from "../../../ui/WorkspaceSelect";
import { useState, type FormEvent } from 'react';
import { Activity, Database, KeyRound, Plus, ShieldCheck, Users } from 'lucide-react';
import type { Audit, User } from '../../shared/contracts';
import { api, useResource } from '../api';
import { Badge, date, Empty, ErrorBox, Field, Loading, Modal, PageTitle, Submit } from '../ui';

export function AuditLog() {
  const { data, error, loading } = useResource<Audit[]>('admin/audit');
  const labels: Record<string, string> = {
    'account.setup': 'Çalışma alanı kuruldu',
    'auth.login': 'Yönetici girişi',
    'auth.password_changed': 'Parola değiştirildi',
    'source.created': 'Veri kaynağı oluşturuldu',
    'source.updated': 'Veri kaynağı güncellendi',
    'connection.created': 'Bağlantı oluşturuldu',
    'connection.updated_test': 'Bağlantı güncellendi · test',
    'connection.updated_live': 'Bağlantı güncellendi · canlı',
    'linkedin_key.created': 'LinkedIn anahtarı kaydedildi',
    'linkedin_key.updated': 'LinkedIn anahtarı güncellendi',
    'linkedin_key.synced': 'LinkedIn dönüşümleri yenilendi',
    'linkedin_connection.created': 'LinkedIn bağlantısı oluşturuldu',
    'linkedin_connection.updated': 'LinkedIn bağlantısı güncellendi',
    'google_key.created': 'Google Ads anahtarı kaydedildi',
    'google_key.updated': 'Google Ads anahtarı güncellendi',
    'google_key.synced': 'Google Ads dönüşümleri yenilendi',
    'google_connection.created': 'Google Ads bağlantısı oluşturuldu',
    'google_connection.updated': 'Google Ads bağlantısı güncellendi',
    'api_key.created': 'API anahtarı oluşturuldu',
    'api_key.revoked': 'API anahtarı iptal edildi',
    'event.replayed': 'Olay yeniden gönderildi',
    'event.test_requested': 'Test olayı istendi',
    'user.created': 'Kullanıcı oluşturuldu',
    'user.updated': 'Kullanıcı güncellendi',
  };
  return (
    <>
      <PageTitle
        eyebrow="GÜVENLİK / İŞLEM GEÇMİŞİ"
        title="Denetim kayıtları"
        description="Çalışma alanındaki son 100 yönetim işlemi. Kayıtlar 90 gün saklanır."
      />
      <ErrorBox message={error} />
      <section className="panel">
        <div className="panel-head">
          <h2>
            <Activity size={18} />
            Yönetim işlemleri
          </h2>
        </div>
        {loading ? (
          <Loading />
        ) : data?.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>İşlem</th>
                  <th>Kullanıcı</th>
                  <th>Hedef kimliği</th>
                  <th>Zaman</th>
                </tr>
              </thead>
              <tbody>
                {data.map((log) => (
                  <tr key={log.id}>
                    <td>
                      <strong>{labels[log.action] || log.action}</strong>
                    </td>
                    <td>{log.actor}</td>
                    <td className="mono">{log.target_id?.slice(0, 18) || '—'}</td>
                    <td>{date(log.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="Henüz kayıt yok" description="Yönetim işlemleri gerçekleştikçe burada görünür." />
        )}
      </section>
    </>
  );
}
type AdminUser = User & { active: number; created_at: number };
export function UserManagement() {
  const { data, error, loading, reload } = useResource<AdminUser[]>('admin/users');
  const [creating, setCreating] = useState(false),
    [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState('');
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setActionError('');
    const f = new FormData(e.currentTarget);
    try {
      await api('admin/users', { method: 'POST', body: Object.fromEntries(f) });
      setCreating(false);
      reload();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function toggle(user: AdminUser) {
    setBusy(true);
    setActionError('');
    try {
      await api('admin/users/' + user.id, {
        method: 'PATCH',
        body: { active: !user.active, role: user.role },
      });
      reload();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="GÜVENLİK / YETKİLER"
        title="Kullanıcı yönetimi"
        description="Yönetici ve salt okunur erişimleri yönetin."
        actions={
          <button
            className="button primary"
            onClick={() => {
              setActionError('');
              setCreating(true);
            }}
          >
            <Plus size={17} />
            Kullanıcı ekle
          </button>
        }
      />
      <ErrorBox message={error || (!creating ? actionError : '')} />
      <section className="panel">
        <div className="panel-head">
          <h2>
            <Users size={18} />
            Ekip üyeleri
          </h2>
        </div>
        {loading ? (
          <Loading />
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Kullanıcı</th>
                  <th>Rol</th>
                  <th>Durum</th>
                  <th>Oluşturuldu</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data?.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <strong>{user.name}</strong>
                      <small>{user.email}</small>
                    </td>
                    <td>
                      {user.role === 'owner'
                        ? 'Hesap sahibi'
                        : user.role === 'admin'
                          ? 'Yönetici'
                          : 'Görüntüleyici'}
                    </td>
                    <td>
                      <Badge tone={user.active ? 'success' : 'muted'}>
                        {user.active ? 'Etkin' : 'Devre dışı'}
                      </Badge>
                    </td>
                    <td>{date(user.created_at)}</td>
                    <td>
                      {user.role !== 'owner' && (
                        <button className="button small" disabled={busy} onClick={() => toggle(user)}>
                          {user.active ? 'Devre dışı bırak' : 'Etkinleştir'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <div className="info-strip">
        <ShieldCheck size={17} />
        <p>
          Hesap sahibi kullanıcıları yönetir. Yöneticiler bağlantıları ve olayları yönetir. Görüntüleyiciler
          yalnızca kayıtları okuyabilir.
        </p>
      </div>
      {creating && (
        <Modal title="Kullanıcı ekle" onClose={() => setCreating(false)}>
          <form onSubmit={create}>
            <ErrorBox message={actionError} />
            <Field label="Ad soyad">
              <input name="name" required minLength={2} maxLength={100} autoFocus />
            </Field>
            <Field label="E-posta">
              <input name="email" type="email" required />
            </Field>
            <Field label="Rol">
              <Select name="role">
                <option value="viewer">Görüntüleyici · salt okunur</option>
                <option value="admin">Yönetici · bağlantı ve olay yönetimi</option>
              </Select>
            </Field>
            <Field
              label="Başlangıç parolası"
              hint="En az 12 karakter. Kullanıcı parolasını Hesabım ekranından değiştirebilir."
            >
              <input
                name="password"
                type="password"
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
              />
            </Field>
            <div className="form-actions">
              <Submit busy={busy}>Kullanıcı oluştur</Submit>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
type SystemData = {
  app: string;
  version: string;
  database: string;
  api_version: string;
  retention_days: number;
  encryption_configured: boolean;
  queue_configured: boolean;
  server_time: number;
};
export function System() {
  const { data, error, loading, reload } = useResource<SystemData>('admin/system');
  return (
    <>
      <PageTitle
        eyebrow="SİSTEM / YAPILANDIRMA"
        title="Sistem durumu"
        description="Cloudflare altyapısı ve uygulama yapılandırması."
        actions={
          <button className="button" onClick={reload}>
            Yenile
          </button>
        }
      />
      <ErrorBox message={error} />
      {loading ? (
        <Loading />
      ) : (
        data && (
          <>
            <div className="system-grid">
              {[
                {
                  title: 'D1 veritabanı',
                  ok: data.database === 'ok',
                  text: 'Bağlantı sorgusu başarılı',
                  icon: Database,
                },
                {
                  title: 'Olay kuyruğu',
                  ok: data.queue_configured,
                  text: 'Queue binding yapılandırıldı',
                  icon: Activity,
                },
                {
                  title: 'Veri şifreleme',
                  ok: data.encryption_configured,
                  text: 'AES-256-GCM anahtarı',
                  icon: KeyRound,
                },
              ].map((item) => (
                <section className="panel system-card" key={item.title}>
                  <item.icon size={24} />
                  <h2>{item.title}</h2>
                  <Badge tone={item.ok ? 'success' : 'danger'}>
                    {item.ok ? 'Hazır' : 'Yapılandırılmalı'}
                  </Badge>
                  <p>{item.text}</p>
                </section>
              ))}
            </div>
            <section className="panel">
              <div className="panel-head">
                <h2>Çalışma alanı ayarları</h2>
              </div>
              <dl className="settings-list">
                <div>
                  <dt>Uygulama sürümü</dt>
                  <dd>{data.version}</dd>
                </div>
                <div>
                  <dt>Varsayılan Meta API sürümü</dt>
                  <dd>{data.api_version}</dd>
                </div>
                <div>
                  <dt>Olay kayıtlarının saklanması</dt>
                  <dd>{data.retention_days} gün</dd>
                </div>
                <div>
                  <dt>Denetim kayıtlarının saklanması</dt>
                  <dd>90 gün</dd>
                </div>
                <div>
                  <dt>Başarılı olay yükü</dt>
                  <dd>Platform kabulünden sonra silinir</dd>
                </div>
                <div>
                  <dt>Şifreli başarısız olay yükü</dt>
                  <dd>Platformun gönderim süresi veya kayıt saklama süresi dolunca silinir</dd>
                </div>
                <div>
                  <dt>Oturum süresi</dt>
                  <dd>8 saat · HttpOnly cookie</dd>
                </div>
                <div>
                  <dt>Sunucu zamanı</dt>
                  <dd>{date(data.server_time)}</dd>
                </div>
              </dl>
            </section>
            <div className="info-strip">
              <ShieldCheck size={18} />
              <p>
                Bu ekran bağlantı ve yapılandırmayı gösterir. Gerçek Meta teslimatını Test Olayları ile
                doğrulayın. Saklama süresi ve secret değerleri Cloudflare yapılandırmasından yönetilir.
              </p>
            </div>
          </>
        )
      )}
    </>
  );
}
export function Account({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function changePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    const f = new FormData(e.currentTarget);
    if (f.get('password') !== f.get('confirm')) {
      setError('Yeni parolalar eşleşmiyor.');
      return;
    }
    setBusy(true);
    try {
      await api('auth/password', {
        method: 'POST',
        body: { current_password: f.get('current_password'), password: f.get('password') },
      });
      onLogout();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle eyebrow="GÜVENLİK / HESABIM" title="Hesabım" description={`${user.name} · ${user.email}`} />
      <section className="panel account-panel">
        <div className="panel-head">
          <h2>
            <KeyRound size={18} />
            Parolanızı değiştirin
          </h2>
        </div>
        <form className="panel-body" onSubmit={changePassword}>
          <ErrorBox message={error} />
          <Field label="Mevcut parola">
            <input name="current_password" type="password" autoComplete="current-password" required />
          </Field>
          <Field label="Yeni parola">
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
            />
          </Field>
          <Field label="Yeni parola tekrar">
            <input
              name="confirm"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
            />
          </Field>
          <p className="form-note">
            Parola değişince açık oturumlarınız kapanır. Yeni parolanızla tekrar giriş yapın.
          </p>
          <div className="form-actions">
            <Submit busy={busy}>Parolayı değiştir</Submit>
          </div>
        </form>
      </section>
    </>
  );
}
