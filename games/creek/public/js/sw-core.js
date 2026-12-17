// packages/pwa 1.0.1 からコピーしたファイル。ここでは直さず、packages/pwa で直してから同期する
/**
 * オフラインでも開けるようにする service worker の本体（packages/pwa）
 * ゲームの sw.js が、このゲームの設定（CACHE・PRECACHE）を書いてから importScripts で読む:
 *
 *   const CACHE = '<ゲーム>-v1';
 *   const PRECACHE = ['./', 'index.html', ..., 'js/sw-core.js'];
 *   importScripts('js/sw-core.js');
 *
 * - 自分のファイルはネットワークを先に使い（更新がすぐ届く）、つながらないときだけキャッシュから返す
 * - 文字（Google Fonts）は変わらないので、キャッシュを先に使う。読まないゲームでは何もしない
 * - オンライン対戦の WebSocket は fetch を通らないので、ここでは扱わない
 * - キャッシュの名前は、直すたびに変えない（変えると、古い版が入れた分が消えて、かえってオフラインに弱くなる）
 * - 同じサイトにほかのゲームも並ぶので、消すのはこのゲームの古い版のキャッシュ（CACHE の末尾の数字だけが違うもの）だけにする
 */

/* global CACHE, PRECACHE */
const CACHE_PREFIX = CACHE.replace(/\d+$/, '');
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
    event.waitUntil(caches.keys()
        .then(keys => Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE).map(key => caches.delete(key))))
        .then(() => self.clients.claim()));
});

// 初めて開いたときは、この service worker が動く前に読み込みが終わっている。
// ページから読み込んだファイル（自分のファイルと Google Fonts）の一覧を受け取り、キャッシュに入れておく。
self.addEventListener('message', event => {
    if (event.data?.type !== 'cache-urls') return;
    const urls = event.data.urls.filter(url => {
        const { origin, hostname } = new URL(url);
        return origin === self.location.origin || FONT_HOSTS.includes(hostname);
    });
    event.waitUntil(caches.open(CACHE).then(cache => Promise.all(urls.map(url => cache.match(url)
        .then(hit => hit || cache.add(url).catch(() => {}))))));
});

self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (!url.protocol.startsWith('http')) return;
    if (FONT_HOSTS.includes(url.hostname)) {
        event.respondWith(caches.match(request).then(hit => hit || fetch(request).then(response => {
            // 字体はキャッシュを先に使うので、失敗した応答（404・5xx）を入れると取り直せなくなる。成功と、中身の見えない opaque（no-cors のスタイルシート）だけ入れる
            if (response.ok || response.type === 'opaque') {
                const copy = response.clone();
                event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, copy)));
            }
            return response;
        })));
        return;
    }
    if (url.origin !== self.location.origin) return;
    event.respondWith(fetch(request).then(response => {
        if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then(cache => cache.put(request, copy));
        }
        return response;
    }).catch(() => caches.match(request, { ignoreSearch: true })
        .then(hit => hit || (request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
