import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  Check,
  Circle,
  Clock3,
  Globe2,
  Link2,
  Send,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type { Stats } from '../../shared/contracts';
import { useResource } from '../api';
import { Badge, date, Empty, ErrorBox, Loading, number, PageTitle } from '../ui';

export default function Overview({ navigate }: { navigate: (page: string) => void }) {
  const { data, error, loading, reload } = useResource<Stats>('admin/overview', 30000);
  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox message={error} />;
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(Date.now() - (6 - index) * 86400000).toISOString().slice(0, 10);
    return data.daily.find((d) => d.day === day) || { day, total: 0, delivered: 0 };
  });
  const max = Math.max(1, ...days.map((day) => day.total));
  const steps = [
    {
      title: 'Veri kaynağınızı ekleyin',
      text: 'Olayların geldiği web sitesini tanımlayın.',
      done: data.sources > 0,
      page: 'sources',
    },
    {
      title: 'Meta bağlantısını kurun',
      text: 'Dataset ID ve erişim token’ınızı ekleyin.',
      done: data.meta_connections > 0,
      page: 'connections',
    },
    {
      title: 'İlk test olayını doğrulayın',
      text: 'Gönderimi Meta Test Events’te doğrulayın.',
      done: data.test_delivered > 0,
      page: 'test',
    },
  ];
  return (
    <>
      <PageTitle
        eyebrow="ÇALIŞMA ALANI / GENEL BAKIŞ"
        title="Dönüşüm kontrol merkezi"
        description="Kaynaklarınızdan reklam platformlarına uzanan veri akışını takip edin."
        actions={
          <>
            <span className="period">SON 7 GÜN · UTC</span>
            <button className="button" onClick={reload}>
              <Activity size={16} />
              Yenile
            </button>
          </>
        }
      />
      <ErrorBox message={error} />
      <div className="overview-banner">
        <div className="banner-symbol">
          <ArrowDownToLine size={26} />
        </div>
        <div>
          <h2>{data.total ? 'Veri akışınız tek merkezde.' : 'İlk dönüşümünüze hazır olun.'}</h2>
          <p>
            {data.total
              ? `${number(data.sources)} etkin kaynak · ${number(data.connections)} etkin bağlantı. Gönderim sonuçları aşağıda.`
              : 'Bir kaynak ekleyin, Meta’yı bağlayın ve ilk olayınızı güvenle test edin.'}
          </p>
        </div>
        <button className="button primary" onClick={() => navigate(data.sources ? 'test' : 'sources')}>
          {data.sources ? 'Test olayı gönder' : 'Veri kaynağı ekle'}
          <ArrowRight size={16} />
        </button>
      </div>
      <div className="stats-grid">
        {[
          {
            label: 'Toplam olay',
            value: data.total,
            note: `${number(data.test)} test olayı dahil`,
            icon: Activity,
            tone: 'blue',
          },
          {
            label: 'Platform kabul etti',
            value: data.delivered,
            note: data.total
              ? `%${Math.round((data.delivered / data.total) * 100)} kabul oranı`
              : 'İlk gönderim bekleniyor',
            icon: Send,
            tone: 'teal',
          },
          {
            label: 'Gönderim bekliyor',
            value: data.pending,
            note: 'Kuyruk ve tekrar denemeler',
            icon: Clock3,
            tone: 'amber',
          },
          {
            label: 'Başarısız',
            value: data.failed,
            note: 'İnceleme gerektiren olaylar',
            icon: ShieldCheck,
            tone: 'red',
          },
        ].map((stat) => (
          <section className={`stat ${stat.tone}`} key={stat.label}>
            <div>
              <span>{stat.label}</span>
              <stat.icon size={18} />
            </div>
            <strong>{number(stat.value)}</strong>
            <small>{stat.note}</small>
          </section>
        ))}
      </div>
      <div className="dashboard-columns">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>
                <TrendingUp size={17} />
                Olay akışı
              </h2>
              <p>Günlük alınan ve kabul edilen olaylar</p>
            </div>
            <div className="legend">
              <span>Alınan</span>
              <span>Kabul edilen</span>
            </div>
          </div>
          <div className="chart-area">
            {data.total === 0 && (
              <div className="chart-empty">
                <Activity size={25} />
                <strong>Henüz olay alınmadı</strong>
                <span>İlk olayınızla birlikte veri akışı burada görünür.</span>
              </div>
            )}
            <div className="chart-grid">
              <span>{number(max)}</span>
              <span>{number(Math.round(max / 2))}</span>
              <span>0</span>
            </div>
            <div className="bars">
              {days.map((day) => (
                <div className="chart-day" key={day.day}>
                  <div
                    className="bar-pair"
                    title={`${day.day}: ${day.total} alınan, ${day.delivered} kabul edilen`}
                  >
                    <div style={{ height: `${(day.total / max) * 100}%` }} />
                    <div style={{ height: `${(day.delivered / max) * 100}%` }} />
                  </div>
                  <span>
                    {new Date(day.day + 'T00:00:00Z').toLocaleDateString('tr-TR', {
                      day: 'numeric',
                      month: 'short',
                      timeZone: 'UTC',
                    })}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="panel-foot">
            Platformun kabul etmesi, reklamla eşleştirme veya dönüşüm atfı yapıldığını göstermez.
          </div>
        </section>
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>
                <Link2 size={17} />
                Başlangıç kontrolü
              </h2>
              <p>{steps.filter((s) => s.done).length} / 3 adım tamamlandı</p>
            </div>
          </div>
          <div className="setup-steps">
            {steps.map((step, i) => (
              <button key={step.title} onClick={() => navigate(step.page)}>
                <span className={step.done ? 'step-num done' : 'step-num'}>
                  {step.done ? <Check size={17} /> : `0${i + 1}`}
                </span>
                <span>
                  <strong>{step.title}</strong>
                  <small>{step.text}</small>
                </span>
                <ArrowRight size={15} />
              </button>
            ))}
          </div>
          <div className="tip">
            <ShieldCheck size={18} />
            <p>
              Yeni Meta bağlantıları test modunda başlar. Canlıya geçmeden önce Meta Test Events ekranını
              kontrol edin.
            </p>
          </div>
        </section>
      </div>
      <div className="dashboard-columns bottom">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>
                <Activity size={17} />
                Son olaylar
              </h2>
              <p>En son alınan 6 olay</p>
            </div>
            <button className="text-button" onClick={() => navigate('events')}>
              Tüm olaylar
              <ArrowRight size={15} />
            </button>
          </div>
          {data.recent.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Olay / kaynak</th>
                    <th>Durum</th>
                    <th>Mod</th>
                    <th>Alınma zamanı</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((event) => (
                    <tr key={event.id}>
                      <td>
                        <strong>{event.event_name}</strong>
                        <small>{event.source_name} · {event.provider === 'google' ? 'Google Ads' : event.provider === 'linkedin' ? 'LinkedIn' : 'Meta'}</small>
                      </td>
                      <td>
                        <Badge status={event.status} />
                      </td>
                      <td>
                        <Badge tone={event.test_mode ? 'warning' : 'blue'}>
                          {event.test_mode ? 'Test' : 'Canlı'}
                        </Badge>
                      </td>
                      <td className="mono">{date(event.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="Olaylarınız burada görünecek"
              description="API üzerinden aldığınız her olayın gönderim durumunu izleyin."
              action={
                <button className="text-button" onClick={() => navigate('guide')}>
                  Entegrasyon rehberini aç
                  <ArrowRight size={15} />
                </button>
              }
            />
          )}
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2>
              <Globe2 size={17} />
              Platformlar
            </h2>
          </div>
          <div className="platform-row">
            <div className="platform-logo meta">∞</div>
            <div>
              <strong>Meta</strong>
              <small>Facebook & Instagram</small>
            </div>
            <Badge tone={data.meta_connections ? 'success' : 'muted'}>
              {data.meta_connections ? `${data.meta_connections} bağlantı` : 'Bağlanmadı'}
            </Badge>
          </div>
          <div className="platform-row">
            <div className="platform-logo linkedin">in</div>
            <div>
              <strong>LinkedIn</strong>
              <small>Conversions API</small>
            </div>
            <Badge tone={data.linkedin_connections ? 'success' : 'muted'}>{data.linkedin_connections ? `${data.linkedin_connections} bağlantı` : 'Bağlanmadı'}</Badge>
          </div>
          <div className="panel-body"><button className="button small" onClick={() => navigate('linkedin-keys')}>LinkedIn hesabı bağla <ArrowRight size={14} /></button></div>
          <div className="platform-row"><div className="platform-logo google">G</div><div><strong>Google Ads</strong><small>Web & Lead Conversions</small></div><Badge tone={data.google_connections ? 'success' : 'muted'}>{data.google_connections ? `${data.google_connections} bağlantı` : 'Bağlanmadı'}</Badge></div>
          <div className="panel-body"><button className="button small" onClick={() => navigate('google-keys')}>Google Ads hesabı bağla <ArrowRight size={14} /></button></div>
          <div className="panel-foot">
            <Circle size={10} /> Yeni platformlar aynı çalışma alanına eklenecek.
          </div>
        </section>
      </div>
    </>
  );
}
