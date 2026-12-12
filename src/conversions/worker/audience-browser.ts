import { visitTrackerFactory } from './visit-browser';
// Served through a configured site’s private service binding. No browser credentials.
export const audienceCss = `#dz-consent{position:fixed;bottom:16px;left:16px;z-index:10000;max-width:min(440px,calc(100vw - 32px));padding:18px;background:#fff;color:#183e32;border:1px solid #bac8bc;font:14px/1.5 system-ui;box-shadow:0 4px 20px #0002}#dz-consent p{margin:0 0 12px}#dz-consent button,#dz-preferences{font:inherit;cursor:pointer;padding:8px 12px;border:1px solid #bac8bc;background:#fff;color:#183e32;margin:4px}#dz-consent button:last-child{background:#006d64;color:white}#dz-preferences{display:block;margin:16px auto}#dz-consent[hidden]{display:none}`;

export function audienceScript(origin: string, pixelId: string) {
  return String.raw`(() => {
  if (window.__omnidockAudience) return;
  if (location.origin !== ${JSON.stringify(origin)}) return;
  window.__omnidockAudience = true;
  const pixel = ${JSON.stringify(pixelId)}, consentKey = 'dz_meta_consent';
  const excluded = /^(?:\/(?:en|fr|de|it|nl|es|pt|ru|ar|az|el|bg|ro|fa))?\/(?:api|admin|yonetim|members|private-admin|client-management|client-portal|admin-login|email|cevap-bildirimi|bildirim-tercihi|notification-preferences|user|u|dashboard|profile|settings|verify-email|reset-password|_private|_ai)(?:\/|$)/;
  const publicPage = () => { try { return !excluded.test(decodeURIComponent(location.pathname)) && !/\.[a-z0-9]+$/i.test(location.pathname) && ![...new URLSearchParams(location.search).keys()].some(k => /^(?:email|token|code|password|access_token|key)$/i.test(k)); } catch { return false; } };
  const blocked = () => navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true;
  const read = name => { try { return decodeURIComponent(document.cookie.split('; ').find(v => v.startsWith(name + '='))?.slice(name.length + 1) || ''); } catch { return ''; } };
  const write = (name, value, age = 7776000) => { document.cookie = name + '=' + encodeURIComponent(value) + '; Path=/; Max-Age=' + age + '; SameSite=Lax; Secure'; };
  const allowed = () => read(consentKey) === 'yes' && !blocked();
  const uuid = () => crypto.randomUUID();
  const visits = (${visitTrackerFactory})(allowed, (path, visit) => {
    void send({ kind: 'visit', path, visit, consent: true, event_name: 'PageView', event_id: visit.page_id, event_time: Math.floor(Date.now()/1000), ...identifiers() });
  });
  let initialized = false, lastPath = '', visitor = '', panel, preference;
  function identifiers() {
    visitor = read('dz_meta_visitor');
    if (!/^[a-f0-9-]{36}$/.test(visitor)) { visitor = uuid(); write('dz_meta_visitor', visitor); }
    let fbp = read('_fbp');
    if (!/^fb\.\d+\.\d{13}\.\d+$/.test(fbp)) {
      fbp = 'fb.1.' + Date.now() + '.' + crypto.getRandomValues(new Uint32Array(1))[0]; write('_fbp', fbp);
    }
    const click = new URLSearchParams(location.search).get('fbclid');
    if (click && /^[a-zA-Z0-9_-]{1,500}$/.test(click)) {
      const current = read('_fbc');
      if (!current.endsWith('.' + click)) write('_fbc', 'fb.1.' + Date.now() + '.' + click);
    }
    return { visitor, fbp, fbc: read('_fbc') || undefined };
  }
  function initPixel() {
    if (initialized) return;
    if (!window.fbq) {
      const f = function() { f.callMethod ? f.callMethod.apply(f, arguments) : f.queue.push(arguments); };
      window.fbq = f; window._fbq = f; f.push = f; f.loaded = true; f.version = '2.0'; f.queue = [];
    }
    // Disable automatic SPA PageViews; this collector owns the paired event ID.
    window.fbq.disablePushState = true;
    window.fbq('set', 'autoConfig', false, pixel);
    window.fbq('init', pixel, { external_id: location.hostname.replace(/^www\./, '') + ':' + visitor });
    if (!document.querySelector('script[src*="connect.facebook.net"][src*="fbevents.js"]')) {
      const script = document.createElement('script'); script.async = true;
      script.src = 'https://connect.facebook.net/en_US/fbevents.js'; document.head.append(script);
    }
    initialized = true;
  }
  async function send(body, attempt = 0) {
    if (!allowed()) return;
    try {
      const response = await fetch('/api/meta/events', {method:'POST', credentials:'same-origin', keepalive:true,
        headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
      if (!response.ok && (response.status >= 500 || response.status === 429)) throw new Error('retry');
    } catch { if (attempt < 2) setTimeout(() => send(body, attempt + 1), 1500 * (attempt + 1)); }
  }
  function page() {
    if (!publicPage() || !allowed()) { visits.stop(); return; }
    const path = location.pathname;
    if (lastPath === path) return;
    const ids = identifiers(); initPixel(); lastPath = path;
    const body = {event_id:uuid(), event_name:'PageView', event_time:Math.floor(Date.now()/1000), path, consent:true, ...ids};
    body.visit = visits.start(body.event_id, path);
    window.fbq('trackSingle', pixel, 'PageView', {}, {eventID:body.event_id});
    void send(body);
  }
  function start() {
    if (!publicPage()) return;
    const en = document.documentElement.lang.startsWith('en');
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/api/meta/style.css'; document.head.append(css);
    panel = document.createElement('section'); panel.id = 'dz-consent'; panel.setAttribute('aria-label', en ? 'Advertising preferences' : 'Reklam tercihleri');
    const text = document.createElement('p'); text.textContent = en
      ? 'Allow advertising measurement? Page visits, browser/click identifiers and your IP address will be sent to this site’s configured Meta dataset through OmniDock. Form contents and uploads are excluded. You can change your choice here. Do Not Track and Global Privacy Control take priority.'
      : 'Reklam ölçümüne izin veriyor musunuz? Sayfa ziyaretleri, tarayıcı/tıklama kimlikleri ve IP adresiniz bu sitenin Meta veri kümesine OmniDock üzerinden gönderilir. Form içerikleri ve dosyalar paylaşılmaz. DNT/GPC tercihleri önceliklidir.';
    panel.append(text);
    const policy = document.createElement('a'); policy.href = '/api/meta/policy'; policy.target = '_blank'; policy.rel = 'noopener noreferrer';
    policy.textContent = en ? 'Advertising and cookie policy' : 'Reklam ve çerez politikası'; panel.append(policy);
    for (const [value, label] of [['no',en ? 'Turn off' : 'Ölçümü kapat'], ['yes',en ? 'Allow' : 'İzin ver']]) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
      button.onclick = () => { write(consentKey, value); panel.hidden = true;
        if (value === 'yes') page(); else { lastPath = ''; visits.stop(); }
      }; panel.append(button);
    }
    panel.hidden = !!read(consentKey) || blocked();

    document.body.append(panel);
    preference = document.createElement('button'); preference.id = 'dz-preferences'; preference.type = 'button';
    preference.textContent = en ? 'Advertising preferences' : 'Reklam tercihleri';
    preference.onclick = () => { panel.hidden = false; panel.querySelector('button').focus(); };
    (document.querySelector('footer') || document.body).append(preference);
    const policyLink = document.createElement('a'); policyLink.href = '/api/meta/policy'; policyLink.textContent = policy.textContent;
    if (!document.querySelector('footer a[href="/api/meta/policy"]')) (document.querySelector('footer') || document.body).append(policyLink);
    page();
  }
  function visit() { if (!panel) start(); else { panel.hidden = !publicPage() || !!read(consentKey); preference.hidden = !publicPage(); page(); } }
  function boot() {
    for (const method of ['pushState','replaceState']) {
      const original = history[method]; history[method] = function() { visits.flush(); const result = original.apply(this, arguments); queueMicrotask(visit); return result; };
    }
    addEventListener('popstate', visit);
    addEventListener('pageshow', e => { if (e.persisted) { lastPath = ''; visit(); } });
    start();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, {once:true}); else boot();
})();`;
}
