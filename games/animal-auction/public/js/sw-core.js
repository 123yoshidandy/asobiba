// packages/pwa 1.6.0 からコピーしたファイル。ここでは直さず、packages/pwa で直してから同期する
/**
 * オフラインでも開けるようにする service worker の本体（packages/pwa）
 * ゲームの sw.js が、このゲームの設定（CACHE・PRECACHE）を書いてから importScripts で読む:
 *
 *   const CACHE = '<ゲーム>-v1';
 *   const PRECACHE = ['./', 'index.html', ..., 'js/sw-core.js'];
 *   importScripts('js/sw-core.js');
 *
 * - 自分のファイルはネットワークを先に使い（更新がすぐ届く）、つながらないときだけキャッシュから返す
 * - ページ（HTML）は、URL の ? 以降（招待の ?room= など）を外して1つだけしまう。`./` と index.html は同じページなので、両方を一緒に新しくする
 * - 電波が弱いとき：ページの返事が NAVIGATE_TIMEOUT_MS かかり、しまったページがあれば、それを返す。
 *   そのページが読むファイルも、しまったものを先に使う（古い HTML と新しい JS を混ぜない）
 * - 文字（Google Fonts）は変わらないので、キャッシュを先に使う。読まないゲームでは何もしない
 * - オンライン対戦の WebSocket は fetch を通らないので、ここでは扱わない
 * - キャッシュの名前は、直すたびに変えない（変えると、古い版が入れた分が消えて、かえってオフラインに弱くなる）
 * - 同じサイトにほかのゲームも並ぶので、消すのはこのゲームの古い版のキャッシュ（CACHE の末尾の数字だけが違うもの）だけにする
 */

/* global CACHE, PRECACHE */
const CACHE_PREFIX = CACHE.replace(/\d+$/, '');
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const NAVIGATE_TIMEOUT_MS = 4000;
// このゲームのトップのページの URL（どちらで開いても同じ中身）。読み込みだけを確かめる道具には URL がないので、使うときに作る
const homeUrls = () => ['./', 'index.html'].map(path => new URL(path, self.location).href);
const isPage = url => url.origin === self.location.origin && (url.pathname.endsWith('/') || url.pathname.endsWith('.html'));
// キャッシュに入れる名前。ページは ? 以降を外す
const cacheKey = url => (isPage(url) ? url.origin + url.pathname : url.href);
// しまったページで開いた画面の id（その画面が読むファイルは、しまったものを先に使う）
const savedClients = new Set();

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
    event.waitUntil(caches.keys()
        .then(keys => Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE).map(key => caches.delete(key))))
        // 前の版が ?room= などを付けたまま入れた、古いページを片付ける
        .then(() => caches.open(CACHE))
        .then(cache => cache.keys().then(requests => Promise.all(requests
            .filter(request => { const url = new URL(request.url); return url.search !== '' && isPage(url); })
            .map(request => cache.delete(request)))))
        .then(() => self.clients.claim()));
});

// 初めて開いたときは、この service worker が動く前に読み込みが終わっている。
// ページから読み込んだファイル（自分のファイルと Google Fonts）の一覧を受け取り、キャッシュに入れておく。
self.addEventListener('message', event => {
    if (event.data?.type !== 'cache-urls') return;
    const urls = event.data.urls.map(url => new URL(url))
        .filter(({ origin, hostname }) => origin === self.location.origin || FONT_HOSTS.includes(hostname))
        .map(cacheKey);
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
    if (request.mode === 'navigate') return openPage(event, url);
    if (savedClients.has(event.clientId)) {
        // そのページから作る Worker が読むファイルも、同じにする
        if (event.resultingClientId) savedClients.add(event.resultingClientId);
        event.respondWith(fromCache(request).then(hit => hit || networkFirst(event, [request])));
        return;
    }
    event.respondWith(networkFirst(event, [request]).catch(() => fromCache(request).then(hit => hit || Response.error())));
});

// まず URL が同じもの、なければ ? 以降を無視して探す
function fromCache(request) {
    return caches.match(request).then(hit => hit || caches.match(request, { ignoreSearch: true }));
}

// ネットワークから取り、成功した応答を keys の名前でキャッシュに入れる（tooLate() が true なら入れない）。
// 保存は waitUntil で待つ（応答を返した直後に service worker が止められても、書き終えるように）
function networkFirst(event, keys, tooLate = () => false) {
    const fetched = fetch(event.request).then(response => {
        if (!response.ok || tooLate()) return { response };
        const copies = keys.map(key => [key, response.clone()]);
        const saved = caches.open(CACHE).then(cache => Promise.all(copies.map(([key, copy]) => cache.put(key, copy))));
        return { response, saved };
    });
    event.waitUntil(fetched.then(({ saved }) => saved).catch(() => {}));
    return fetched.then(({ response }) => response);
}

function openPage(event, url) {
    const key = cacheKey(url);
    const home = homeUrls();
    const cached = fromCache(key).then(hit => hit || caches.match('index.html'));
    const useCached = hit => {
        if (event.resultingClientId) savedClients.add(event.resultingClientId);
        return hit;
    };
    let timer = null;
    let arrived = false;
    let gaveUp = false;
    // 間に合わなかったページは、キャッシュに入れない（次につながらないとき、新しい HTML と古い JS が混ざるため）
    const network = networkFirst(event, home.includes(key) ? home : [key], () => gaveUp);
    const settle = () => { arrived = true; if (timer !== null) clearTimeout(timer); };
    network.then(settle, settle);
    const offline = () => cached.then(hit => (hit ? useCached(hit) : Response.error()));
    const answers = [network.catch(offline)];
    // 画面の id が分からないブラウザでは、読むファイルをそろえられないので、時間では切り替えない
    if (event.resultingClientId) {
        answers.push(new Promise(resolve => {
            timer = setTimeout(() => cached.then(hit => {
                if (!hit || arrived) return;
                gaveUp = true;
                resolve(useCached(hit));
            }), NAVIGATE_TIMEOUT_MS);
        }));
    }
    event.respondWith(Promise.race(answers));
}
