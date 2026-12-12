import { ArrowRight, BookOpen, Code2, Copy, ShieldCheck } from 'lucide-react';
import { CopyButton, PageTitle } from '../ui';
import { eventsOrigin } from '../../shared/hosts';

export default function Guide() {
  const origin = eventsOrigin(location.origin);
  const code = `// Yalnızca sunucuda çalıştırın. İzin kontrolünü kendi sisteminizde yapın.\nconst eventId = order.id; // Pixel ile aynı kalıcı kimlik\nconst response = await fetch("${origin}/api/v1/events", {\n  method: "POST",\n  headers: {\n    "Authorization": "Bearer " + process.env.OMNIDOCK_API_KEY,\n    "Content-Type": "application/json"\n  },\n  body: JSON.stringify({\n    consent: customer.marketingConsent === true,\n    data: [{\n      event_name: "Purchase",\n      event_id: eventId,\n      event_time: Math.floor(order.paidAt.getTime() / 1000),\n      action_source: "website",\n      event_source_url: "https://sirketiniz.com/tesekkurler",\n      user_data: {\n        em: customer.email,\n        ph: customer.phoneWithCountryCode,\n        client_ip_address: visitor.ip,\n        client_user_agent: visitor.userAgent,\n        fbp: visitor.fbp,\n        fbc: visitor.fbc\n      },\n      custom_data: { value: order.total, currency: "TRY" }\n    }]\n  })\n});\nconst receipt = await response.json();\nif (!response.ok) throw new Error(receipt.error);\n// 202 = kalıcı kuyruğa alındı. Teslimat durumunu ayrıca sorgulayın.\nconsole.log(receipt);`;
  return (
    <>
      <PageTitle
        eyebrow="GELİŞTİRİCİ / DOKÜMANTASYON"
        title="Entegrasyon rehberi"
        description="Sunucunuzdan tek bir endpoint’e güvenilir dönüşüm akışı."
      />
      <div className="integration-flow">
        <div>
          <Code2 size={21} />
          <strong>Sunucunuz</strong>
          <small>Web sitesi / CRM</small>
        </div>
        <ArrowRight size={22} />
        <div className="highlight">
          <ShieldCheck size={21} />
          <strong>OmniDock</strong>
          <small>Doğrula · Kaydet · Gönder</small>
        </div>
        <ArrowRight size={22} />
        <div>
          <span className="meta-symbol">∞</span>
          <strong>Meta / LinkedIn / Google</strong>
          <small>Conversions API</small>
        </div>
      </div>
      <div className="guide-columns">
        <section className="panel">
          <div className="panel-head">
            <h2>
              <Code2 size={17} />
              Meta sunucu entegrasyonu · JavaScript
            </h2>
            <CopyButton value={code} />
          </div>
          <pre className="code-block">{code}</pre>
        </section>
        <aside>
          <section className="panel">
            <div className="panel-head">
              <h2>
                <BookOpen size={17} />
                İstek sözleşmesi
              </h2>
            </div>
            <dl className="api-contract">
              <div>
                <dt>POST /api/v1/events</dt>
                <dd>En fazla 100 olay / istek; 256 KB gövde sınırı.</dd>
              </div>
              <div>
                <dt>Authorization: Bearer …</dt>
                <dd>Kaynağa özel API anahtarı. Tarayıcıda kullanmayın.</dd>
              </div>
              <div>
                <dt>consent: true</dt>
                <dd>İzin yoksa olaylar gönderilmez veya kaydedilmez.</dd>
              </div>
              <div>
                <dt>event_id</dt>
                <dd>Her dönüşüm için kalıcı kimlik. Tekrar denemelerde aynı kimliği koruyun.</dd>
              </div>
              <div>
                <dt>event_time</dt>
                <dd>Gerçek olay zamanı; Unix saniyesi. Meta/LinkedIn için son 7 gün; Google Web güçlendirmesi için 24 saat.</dd>
              </div>
              <div>
                <dt>202 Accepted</dt>
                <dd>Olay kalıcı kuyruğa alındı. Platform tarafından kabul edildiği anlamına gelmez.</dd>
              </div>
            </dl>
          </section>
          <div className="info-strip">
            <Copy size={17} />
            <p>
              Meta Pixel kullanıyorsanız tarayıcı olayındaki <code>eventID</code> ile sunucu{' '}
              <code>event_id</code> değerini aynı tutun.
            </p>
          </div>
        </aside>
      </div>
      <div className="guide-columns">
        <section className="panel">
          <div className="panel-head">
            <h2>Teslimat durumunu sorgulayın</h2>
          </div>
          <div className="panel-body">
            <pre className="inline-code">
              GET {origin}/api/v1/events/&#123;receipt.events[0].id&#125;
              <br />
              Authorization: Bearer OMNIDOCK_API_KEY
            </pre>
            <p>
              Durumlar: <code>pending → processing → delivered</code>. Geçici hatalar <code>retry</code>,
              kalıcı hatalar <code>failed</code> olarak görünür. Kaynaklar birbirlerinin olaylarını
              sorgulayamaz.
            </p>
          </div>
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2>Meta eşleştirme ve veri işleme</h2>
          </div>
          <div className="panel-body">
            <p>
              E-posta, telefon, isim ve konum alanları normalize edilip SHA-256 ile hash’lenir. Önceden
              SHA-256 hash’lenmiş alanlar tekrar hash’lenmez.
            </p>
            <p>
              PageView, ViewContent, Contact, CompleteRegistration ve diğer tüm Meta olayları aynı
              eşleştirme alanlarını destekler: <code>em</code> (e-posta), <code>ph</code> (ülke kodlu
              telefon), <code>external_id</code> (sitenizdeki kalıcı ziyaretçi/müşteri kimliği) ve
              <code> fb_login_id</code> (yalnız gerçek Facebook Login kimliği). External ID de SHA-256
              ile hash’lenir; Facebook Login ID hash’lenmeden iletilir. Bilinmeyen alanları gönderime
              eklemeyin; anonim ziyaretçinin e-posta veya telefonunu tahmin etmeyin.
            </p>
            <p>
              Pixel ve CAPI aynı olay için aynı <code>event_name</code>, <code>eventID / event_id</code>
              ve ziyaretçi kimliklerini kullanmalı. İlk olaydan önce, izin verildiğinde tarayıcı
              kimliğini hazırlayın. <code>fbc</code> yalnız gerçek <code>fbclid</code> veya mevcut geçerli
              çerezden alınır; organik ziyaretlerde boş olması normaldir. Eşleştirme alanı yüzdesi,
              olay teslimatı ve tekilleştirme ayrı ölçümlerdir.
            </p>
            <p>
              <code>fbc</code>, <code>fbp</code>, IP ve user agent hash’lenmez. Ziyaretçinin bilgilerini
              iletin; sunucunun IP adresini kullanmayın. Gönderim tamamlandığında şifreli olay yükü silinir.
            </p>
            <p>
              LDU için <code>data_processing_options: ["LDU"]</code>, ülke ve eyalet parametrelerini
              iletebilirsiniz. Bu ayar sizin izin yönetiminizin yerini almaz.
            </p>
            <a
              className="text-link"
              href="https://developers.facebook.com/documentation/ads-commerce/conversions-api"
              target="_blank"
              rel="noreferrer"
            >
              Meta Conversions API dokümantasyonu ↗
            </a>
          </div>
        </section>
      </div>
      <section className="panel">
        <div className="panel-head"><h2>LinkedIn Direct API</h2><a className="button small" href="#linkedin-keys">LinkedIn anahtarları</a></div>
        <div className="panel-body">
          <ol>
            <li>Campaign Manager’da Conversions API dönüşümü oluşturun ve ilgili reklam setlerine atayın.</li>
            <li>Genel Ayarlar → LinkedIn → Anahtarlar’da reklam hesabı ID ve erişim anahtarını kaydedin. Hesabın Direct API dönüşümleri otomatik alınır.</li>
            <li>Platform Bağlantıları’nda LinkedIn seçin. Web sitesi, kayıtlı anahtar ve olay adı → dönüşüm kuralı eşleştirmelerini seçip canlı gönderimi etkinleştirin.</li>
            <li>Sunucunuzdan aşağıdaki biçimde LinkedIn hedefli olay gönderin. Mevcut Meta entegrasyonu tek başına LinkedIn’e olay göndermez.</li>
          </ol>
          <pre className="code-block">{`// Aynı POST /api/v1/events ve kaynağa özel Bearer API anahtarı.
// Yalnızca gerçek dönüşümleri, geçerli pazarlama izniyle gönderin.
{
  "provider": "linkedin",
  "consent": true,
  "data": [{
    "event_name": "CompleteRegistration",
    "event_id": "kaydin-kalici-kimligi",
    "event_time": 1790794800,
    "action_source": "website",
    "event_source_url": "https://sirketiniz.com/register",
    "user_data": {
      "em": "kullanicinin-gercek-epostasi@example.com",
      "client_user_agent": "Ziyaretcinin gercek user agent degeri"
    }
  }]
}`}</pre>
          <p>Örnekteki zamanı gerçek olayın Unix saniyesiyle değiştirin. OmniDock son 7 günü kabul eder ve LinkedIn’e milisaniye olarak iletir. E-posta normalize edilip SHA-256 ile hash’lenir; önceden hash’lenmiş değer yeniden hash’lenmez. Varsa ziyaretçinin <code>li_fat_id</code> veya IPv4 adresi de kullanılabilir; IPv6 iletilmez.</p>
          <p>Insight Tag ile aynı dönüşüm gönderiliyorsa tarayıcıdaki <code>event_id</code> ve sunucu olayının <code>event_id</code> değeri aynı olmalı. OmniDock bunu LinkedIn API’sine <code>eventId</code> olarak aktarır. Meta Test Events aracı LinkedIn için kullanılmaz; anahtar doğrulaması canlı dönüşüm üretmez.</p>
          <p>Olay Kayıtları’nda LinkedIn filtresini seçin. “Kabul edildi”, LinkedIn’in HTTP 201 yanıtını gösterir; reklam atfı ve kampanya raporları LinkedIn’de ayrıca doğrulanmalıdır.</p>
          <a className="text-link" href="https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api" target="_blank" rel="noreferrer">LinkedIn Conversions API dokümantasyonu ↗</a>
        </div>
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Google Ads · Web ve lead dönüşümleri</h2><a className="button small" href="#conversions-google-guide">API kılavuzu</a></div>
        <div className="panel-body">
          <ol>
            <li>Google Cloud projesinde Google Ads API ve Data Manager API’yi açın. Google Ads API erişim seviyesini bu projeden alın.</li>
            <li>OAuth istemcisi oluşturun. Hesabın yetkili kullanıcısıyla <code>https://www.googleapis.com/auth/adwords</code> ve <code>https://www.googleapis.com/auth/datamanager</code> izinlerini verip offline erişim için refresh token alın. OAuth Playground’da kendi istemci bilgilerinizi kullanabilirsiniz.</li>
            <li>Genel Ayarlar → Google Ads → Anahtarlar’da Client ID, Client Secret, refresh token ve müşteri ID’yi bir kez kaydedin. Erişim token’ı sunucuda otomatik yenilenir. OAuth uygulamasının test durumundaki token’ı 7 gün sonra bitebilir; kalıcı kullanım için Google projesinin yayın durumunu düzenleyin.</li>
            <li>Google Ads → Goals → Settings → Customer data use altında enhanced conversions’ı açıp müşteri verisi şartlarını değerlendirin ve kabul edin. Güncel ayar web ve lead için ortaktır. Dönüşümleri yenileyin.</li>
            <li>Bağlantıda gerçek dönüşümün oluştuğu siteyi, kayıtlı anahtarı, olay adını ve Google dönüşümünü seçin. Kayıt shop.example üzerinde tamamlanıyorsa shop.example kaynağını kullanın.</li>
          </ol>
          <p><a className="text-link" href="#conversions-google-guide">Google Ads API guide</a>: OAuth, conversion actions, source mapping and server delivery.</p>
          <p><strong>Web:</strong> Google tag mevcut dönüşümü göndermeli. Tag’in <code>transaction_id</code> değeriyle API’nin <code>google.order_id</code> değeri aynı olmalı. Güçlendirme 24 saat içinde gönderilir ve yeni bir dönüşüm oluşturmaz.</p>
          <p><strong>Lead:</strong> Google’da UPLOAD_CLICKS türünde bir içe aktarma hedefi seçin. OmniDock, güncel Data Manager API ile gerçek dönüşümü gönderir. GCLID, GBRAID, WBRAID, izinli müşteri verisi, sepet, özel değişkenler ve müşteri özellikleri desteklenir. Aynı kaydı ayrı iki birincil hedefe göndererek çift saymayın.</p>
          <pre className="code-block">{JSON.stringify({ provider: 'google', consent: true, validate_only: true, data: [{ event_name: 'CompleteRegistration', event_id: 'register-unique-id', event_time: 'GERÇEK_UNIX_SANİYESİ', action_source: 'website', event_source_url: 'https://shop.example/register', user_data: { em: 'gercek-kullanici@example.com', client_user_agent: 'Ziyaretçinin gerçek user agent değeri' }, google: { operation: 'enhancement', order_id: 'register-unique-id', ad_user_data: 'GRANTED', ad_personalization: 'DENIED' } }] }, null, 2)}</pre>
          <p><code>validate_only: true</code> Google’da doğrular; dönüşüm oluşturmaz ve olay tablosuna yazmaz. Gerçek gönderimde bu alanı kaldırın. <code>ad_user_data</code> ve <code>ad_personalization</code> değerlerini ziyaretçinin ayrı izin tercihlerinden alın; örnekteki değerleri herkese sabitlemeyin.</p>
          <p>Ham e-posta ve E.164 telefonu sunucudan iletin; OmniDock Google’a uygun normalize edip SHA-256 ile hash’ler. Google’a göre hash’lenmiş veri kullanıyorsanız <code>google.hashes_normalized: true</code> bildirin. Meta için hash’lenmiş veriyi kopyalamayın.</p>
          <p>Değer düzeltmek için <code>operation: "restatement"</code>, orijinal <code>order_id</code>, <code>adjustment_time</code> ve yeni toplam <code>custom_data.value / currency</code> gönderin. İptalde <code>operation: "retraction"</code> kullanın. Yeni işlem için yeni <code>event_id</code> seçin; orijinal olay zamanını koruyun.</p>
          <p>Data Manager’ın request ID dönmesi yalnızca isteğin alındığını gösterir. OmniDock işlem sonucunu sorgular; kabul durumu Google’ın SUCCESS yanıtından sonra görünür. Reklam atfı ve raporlar Google Ads’te ayrıca doğrulanır.</p>
          <a className="text-link" href="https://developers.google.com/google-ads/api/docs/conversions/upload-online#enhanced-conversions-web" target="_blank" rel="noreferrer">Enhanced conversions for web ↗</a>{' · '}
          <a className="text-link" href="https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/send-events" target="_blank" rel="noreferrer">Google Data Manager ↗</a>
        </div>
      </section>
    </>
  );
}
