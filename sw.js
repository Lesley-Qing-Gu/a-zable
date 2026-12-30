/* 把 app 存在手机里：先用存好的打开，再在后台换新的。菜以 GitHub 仓库为准，这里只是副本。 */
const SHELL = 'az-shell', IMG = 'az-img', DATA = 'az-data', FONT = 'az-font', KEEP = [SHELL, IMG, DATA, FONT];
const ROOT = new URL('./', self.registration.scope).href;
const PAGE = ROOT; // 网页本身，不管网址后面带什么

const late = (p, ms) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('late')), ms); p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); }); });
const put = async (c, k, r) => (await caches.open(c)).put(k, r).catch(() => {});

// 只存完整的网页：半截的宁可不要
async function freshPage() {
  const r = await fetch(PAGE, { cache: 'no-cache' });
  if (!r.ok) throw new Error(r.status);
  const t = await r.text();
  if (!t.includes('id="app"') || !/<\/script>\s*(<\/body>\s*)?(<\/html>\s*)?$/.test(t)) throw new Error('half');
  const mk = () => new Response(t, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  await put(SHELL, PAGE, mk());
  return mk();
}
const oldPage = async () => (await caches.open(SHELL)).match(PAGE);

async function first(cache, key, req, ok) { // 有就直接用，没有才下载
  const c = await caches.open(cache), hit = await c.match(key);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok && (!ok || ok(r))) c.put(key, r.clone()).catch(() => {});
  return r;
}
async function swr(cache, key, req, ev) { // 先用旧的，后台换新的
  const c = await caches.open(cache), hit = await c.match(key);
  const net = fetch(req).then(r => { if (r.ok) c.put(key, r.clone()).catch(() => {}); return r; });
  if (!hit) return net;
  ev.waitUntil(net.catch(() => {}));
  return hit;
}
async function trim(cache, max) { const c = await caches.open(cache), ks = await c.keys(); for (const k of ks.slice(0, Math.max(0, ks.length - max))) await c.delete(k); }

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(freshPage()); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('az-') && !KEEP.includes(k)) await caches.delete(k);
  await trim(IMG, 600);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const q = e.request;
  if (q.method !== 'GET') return;
  const u = new URL(q.url);
  if (u.hostname === 'fonts.googleapis.com' && q.mode === 'cors') return e.respondWith(swr(FONT, q.url, q, e));
  if (u.hostname === 'fonts.gstatic.com' && q.mode === 'cors') return e.respondWith(first(FONT, q.url, q));
  if (!q.url.startsWith(ROOT)) return;
  const p = u.href.slice(ROOT.length).split(/[?#]/)[0], key = ROOT + p;

  if (p === '' || p === 'index.html') {
    if (q.mode !== 'navigate') return e.respondWith(freshPage().catch(() => Response.error())); // app 自己来问有没有新版
    return e.respondWith((async () => {
      const old = await oldPage();
      if (old && !u.searchParams.has('t')) return old;
      try { return await (old ? late(freshPage(), 10000) : freshPage()); } catch { return old || fetch(q); }
    })());
  }
  if (p === 'data/dishes.json') return e.respondWith((async () => {
    const net = fetch(q).then(r => { if (r.ok) e.waitUntil(put(DATA, key, r.clone())); return r; });
    const c = await (await caches.open(DATA)).match(key);
    try { return await (c ? late(net, 3000) : net); } catch (x) { if (c) { net.catch(() => {}); return c; } throw x; }
  })());
  if (p.startsWith('data/img/')) return e.respondWith(first(IMG, key, q, r => /^image\//.test(r.headers.get('Content-Type') || '')));
  if (p.endsWith('.bin') || p === 'sw.js') return; // 抠图模型自己有一份缓存
  if (/\.(js|png|svg|webmanifest)$/.test(p)) return e.respondWith(swr(SHELL, key, q, e));
});
