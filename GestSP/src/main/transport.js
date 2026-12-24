'use strict';
/* Transport réseau de l'application : pile réseau d'Electron/Chromium.
   - proxy et certificats de Windows (comme le navigateur) ;
   - cookies de la session « persist:gestsp », partagés avec la fenêtre de connexion du site ;
   - redirections suivies une à une pour connaître l'adresse finale (détection de la page de connexion). */
function electronTransport(ses) {
  const { net } = require('electron');
  function request({ method = 'GET', url, headers = {}, body = null, stream = false, timeout = 60000 }) {
    return new Promise((resolve, reject) => {
      let finalUrl = url, done = false;
      const fin = (fn, v) => { if (!done) { done = true; clearTimeout(timer); fn(v); } };
      const req = net.request({ method, url, session: ses, useSessionCookies: true, redirect: 'manual' });
      for (const [k, v] of Object.entries(headers)) if (!/^content-length$/i.test(k)) req.setHeader(k, String(v));
      req.on('redirect', (status, m, newUrl) => { finalUrl = newUrl; req.followRedirect(); });
      const timer = setTimeout(() => { req.abort(); fin(reject, Object.assign(new Error('délai dépassé'), { code: 'ETIMEDOUT' })); }, timeout);
      req.on('response', res => {
        const h = {}; for (const [k, v] of Object.entries(res.headers)) h[k.toLowerCase()] = v;
        if (stream) return fin(resolve, { status: res.statusCode, headers: h, url: finalUrl, stream: res });
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => fin(resolve, { status: res.statusCode, headers: h, url: finalUrl, body: Buffer.concat(chunks) }));
        res.on('error', e => fin(reject, e));
      });
      req.on('error', e => fin(reject, e));
      if (body != null && body.length) req.write(body);
      req.end();
    });
  }
  return {
    request,
    cookieNames: async u => (await ses.cookies.get({ url: u })).map(c => c.name),
    clear: async () => { await ses.clearStorageData({ storages: ['cookies'] }); },
  };
}
module.exports = { electronTransport };
