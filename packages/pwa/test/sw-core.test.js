import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const CORE = fs.readFileSync(path.join(import.meta.dirname, '../src/sw-core.js'), 'utf8');
const ORIGIN = 'https://example.github.io';

// service worker の中を、偽の caches・fetch で動かす。ゲームの sw.js と同じく、設定を書いてから本体を読む
// timers: true なら、setTimeout を手で進める（expire() で、待っている時間切れを起こす）
function load({ cache = 'azul-v1', precache = ['./', 'index.html'], existing = {}, network = () => new Response('net'), timers = false } = {}) {
    const stores = new Map(Object.entries(existing).map(([name, entries]) => [name, new Map(Object.entries(entries))]));
    const keyOf = (request) => new URL(typeof request === 'string' ? request : request.url, `${ORIGIN}/azul/sw.js`).href;
    const strip = (href) => href.replace(/\?.*$/, '');
    const find = (store, request, options) => {
        const key = keyOf(request);
        const hit = options?.ignoreSearch ? [...store].find(([name]) => strip(name) === strip(key))?.[1] : store.get(key);
        return hit?.clone();
    };
    const open = (name) => {
        if (!stores.has(name)) stores.set(name, new Map());
        const store = stores.get(name);
        return {
            match: async (request, options) => find(store, request, options),
            keys: async () => [...store.keys()].map(url => ({ url })),
            delete: async (request) => store.delete(keyOf(request)),
            put: async (request, response) => { store.set(keyOf(request), response); },
            add: async (request) => { store.set(keyOf(request), await fetchFn(request)); },
            addAll: async (requests) => { for (const request of requests) store.set(keyOf(request), await fetchFn(request)); }
        };
    };
    const caches = {
        open: async (name) => open(name),
        keys: async () => [...stores.keys()],
        delete: async (name) => stores.delete(name),
        match: async (request, options) => {
            for (const name of stores.keys()) {
                const hit = await open(name).match(request, options);
                if (hit) return hit;
            }
            return undefined;
        }
    };
    const fetchFn = async (request) => network(typeof request === 'string' ? request : request.url);
    const listeners = {};
    const self = {
        location: new URL(`${ORIGIN}/azul/sw.js`),
        addEventListener: (type, fn) => { listeners[type] = fn; },
        skipWaiting: async () => {},
        clients: { claim: async () => {} }
    };
    const pending = [];
    const fakeSetTimeout = (fn) => pending.push(fn);
    const context = vm.createContext({
        self, caches, fetch: fetchFn, URL, Response, Promise,
        setTimeout: timers ? fakeSetTimeout : setTimeout,
        clearTimeout: timers ? (id) => { pending[id - 1] = null; } : clearTimeout
    });
    const expire = () => pending.splice(0).forEach(fn => fn?.());
    vm.runInContext(`const CACHE = ${JSON.stringify(cache)}; const PRECACHE = ${JSON.stringify(precache)};\n${CORE}`, context);
    // 応答の Promise と、waitUntil に渡されたものを分けて返す
    const emit = (type, event = {}) => {
        const waits = [];
        let responded;
        listeners[type]({ ...event, waitUntil: (p) => { waits.push(p); }, respondWith: (p) => { responded = p; } });
        return { responded, done: () => Promise.all(waits) };
    };
    const dispatch = async (type, event) => {
        const { responded, done } = emit(type, event);
        const response = await responded;
        await done();
        return response;
    };
    return { stores, dispatch, emit, expire };
}

const get = (url, mode = 'no-cors', ids = {}) => ({ ...ids, request: { method: 'GET', url: new URL(url, `${ORIGIN}/azul/`).href, mode } });
const offline = () => { throw new TypeError('offline'); };
const textOf = async (store, path) => store.get(new URL(path, `${ORIGIN}/azul/`).href)?.clone().text();
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('install と activate', () => {
    it('install で PRECACHE を同じ名前のキャッシュに入れ、前からある分は残す（名前を変えないので、前の版の service worker が入れた分も使える）', async () => {
        const { stores, dispatch } = load({ existing: { 'azul-v1': { [`${ORIGIN}/azul/js/old.js`]: new Response('old') } } });
        await dispatch('install');
        expect([...stores.get('azul-v1').keys()].sort()).toEqual([`${ORIGIN}/azul/`, `${ORIGIN}/azul/index.html`, `${ORIGIN}/azul/js/old.js`]);
    });

    it('activate で消すのは、このゲームの別の版だけ（ほかのゲームのキャッシュは消さない）', async () => {
        const { stores, dispatch } = load({ existing: { 'azul-v0': {}, 'azul-v1': {}, 'azul-solo-v1': {}, 'chess-v1': {} } });
        await dispatch('activate');
        expect([...stores.keys()].sort()).toEqual(['azul-solo-v1', 'azul-v1', 'chess-v1']);
    });
});

describe('fetch', () => {
    it('自分のファイルはネットワークを先に使い、取れたものをキャッシュに入れる', async () => {
        const { stores, dispatch } = load();
        const response = await dispatch('fetch', get('js/main.js'));
        expect(await response.text()).toBe('net');
        expect(stores.get('azul-v1').has(`${ORIGIN}/azul/js/main.js`)).toBe(true);
    });

    it('つながらないときはキャッシュから返し、画面の移動でなければ index.html にも頼らない', async () => {
        const { dispatch } = load({ network: offline, existing: { 'azul-v1': { [`${ORIGIN}/azul/js/main.js`]: new Response('cached'), [`${ORIGIN}/azul/index.html`]: new Response('page') } } });
        expect(await (await dispatch('fetch', get('js/main.js?v=2'))).text()).toBe('cached');
        expect(await (await dispatch('fetch', get('?room=ABCD', 'navigate'))).text()).toBe('page');
        expect((await dispatch('fetch', get('js/none.js'))).type).toBe('error');
    });

    it('字体はキャッシュを先に使い、ほかのサイトと GET 以外は扱わない', async () => {
        const font = 'https://fonts.gstatic.com/s/x.woff2';
        const { dispatch } = load({ existing: { 'azul-v1': { [font]: new Response('font') } }, network: () => { throw new Error('not used'); } });
        expect(await (await dispatch('fetch', { request: { method: 'GET', url: font, mode: 'cors' } })).text()).toBe('font');
        expect(await dispatch('fetch', { request: { method: 'GET', url: 'https://other.example/x.js', mode: 'cors' } })).toBeUndefined();
        expect(await dispatch('fetch', { request: { method: 'POST', url: `${ORIGIN}/azul/api`, mode: 'cors' } })).toBeUndefined();
    });
});

describe('字体をネットワークから取ったとき', () => {
    const font = 'https://fonts.gstatic.com/s/y.woff2';
    const fontRequest = { request: { method: 'GET', url: font, mode: 'cors' } };

    it('成功した応答はキャッシュに入れ、失敗した応答（404・5xx）は入れない（キャッシュを先に使うので、入れると取り直せなくなる）', async () => {
        const ok = load({ network: () => new Response('font', { status: 200 }) });
        await ok.dispatch('fetch', fontRequest);
        expect(await (ok.stores.get('azul-v1').get(font)).text()).toBe('font');

        const failed = load({ network: () => new Response('nope', { status: 503 }) });
        expect((await failed.dispatch('fetch', fontRequest)).status).toBe(503);
        expect(failed.stores.get('azul-v1')?.has(font) ?? false).toBe(false);
    });

    it('中身の見えない応答（no-cors のスタイルシート。type が opaque）は入れる', async () => {
        const opaque = { ok: false, type: 'opaque', status: 0, clone() { return this; } };
        const { stores, dispatch } = load({ network: () => opaque });
        await dispatch('fetch', fontRequest);
        expect(stores.get('azul-v1').get(font)).toBe(opaque);
    });
});

describe('cache-urls', () => {
    it('ページが読んだファイルのうち、自分のものと字体だけをキャッシュに入れる', async () => {
        const { stores, dispatch } = load();
        await dispatch('message', { data: { type: 'cache-urls', urls: [`${ORIGIN}/azul/js/a.js`, 'https://fonts.googleapis.com/css2', 'https://other.example/x.js'] } });
        expect([...stores.get('azul-v1').keys()].sort()).toEqual([`${ORIGIN}/azul/js/a.js`, 'https://fonts.googleapis.com/css2']);
    });
});

describe('ページの ? 以降と、`./`・index.html', () => {
    it('招待の URL で開いたページは ? を外してしまい、あとでつながらずに開いても新しい版を返す', async () => {
        let version = 1;
        let online = true;
        const { stores, dispatch } = load({ network: () => { if (!online) offline(); return new Response(`v${version}`); } });
        await dispatch('install');
        await dispatch('fetch', get('./?room=1234', 'navigate'));
        version = 2;
        await dispatch('fetch', get('./', 'navigate'));
        expect([...stores.get('azul-v1').keys()].sort()).toEqual([`${ORIGIN}/azul/`, `${ORIGIN}/azul/index.html`]);
        online = false;
        for (const path of ['./', 'index.html', './?room=1234']) {
            expect(await (await dispatch('fetch', get(path, 'navigate'))).text(), path).toBe('v2');
        }
    });

    it('activate で、前の版が ? を付けたまま入れたページを消す（ほかのファイルは残す）', async () => {
        const { stores, dispatch } = load({ existing: { 'azul-v1': {
            [`${ORIGIN}/azul/?room=1234`]: new Response('old'), [`${ORIGIN}/azul/index.html?play`]: new Response('old'),
            [`${ORIGIN}/azul/`]: new Response('page'), [`${ORIGIN}/azul/js/a.js?v=1`]: new Response('a')
        } } });
        await dispatch('activate');
        expect([...stores.get('azul-v1').keys()].sort()).toEqual([`${ORIGIN}/azul/`, `${ORIGIN}/azul/js/a.js?v=1`]);
    });

    it('cache-urls のページの URL も ? を外す', async () => {
        const { stores, dispatch } = load();
        await dispatch('message', { data: { type: 'cache-urls', urls: [`${ORIGIN}/azul/?room=1234`] } });
        expect([...stores.get('azul-v1').keys()]).toEqual([`${ORIGIN}/azul/`]);
    });
});

describe('電波が弱いとき', () => {
    const saved = () => ({ 'azul-v1': { [`${ORIGIN}/azul/`]: new Response('old page'), [`${ORIGIN}/azul/js/main.js`]: new Response('old js') } });
    // ページの返事だけを、あとから届ける
    const slowPage = () => {
        let arrive;
        const page = new Promise((resolve) => { arrive = () => resolve(new Response('new page')); });
        return { arrive: () => arrive(), network: (url) => (url.endsWith('.js') ? new Response('new js') : page) };
    };

    it('ページの返事が遅ければ、しまったページを返し、その画面のファイルもしまったものを使う。遅れて届いたページは入れない', async () => {
        const slow = slowPage();
        const { stores, emit, expire, dispatch } = load({ network: slow.network, existing: saved(), timers: true });
        const page = emit('fetch', get('./', 'navigate', { resultingClientId: 'a' }));
        await tick();
        expire();
        expect(await (await page.responded).text()).toBe('old page');
        expect(await (await dispatch('fetch', get('js/main.js', 'cors', { clientId: 'a' }))).text()).toBe('old js');
        slow.arrive();
        await page.done();
        expect(await textOf(stores.get('azul-v1'), './')).toBe('old page');
        // ほかの画面は、ネットワークを先に使う
        expect(await (await dispatch('fetch', get('js/main.js', 'cors', { clientId: 'b' }))).text()).toBe('new js');
    });

    it('間に合えば、新しいページとファイルを使う', async () => {
        const slow = slowPage();
        const { emit, expire, dispatch } = load({ network: slow.network, existing: saved(), timers: true });
        const page = emit('fetch', get('./', 'navigate', { resultingClientId: 'a' }));
        slow.arrive();
        expect(await (await page.responded).text()).toBe('new page');
        await page.done();
        expire();
        expect(await (await dispatch('fetch', get('js/main.js', 'cors', { clientId: 'a' }))).text()).toBe('new js');
    });

    it('しまったページがなければ、時間がかかってもネットワークを待つ', async () => {
        const slow = slowPage();
        const { emit, expire } = load({ network: slow.network, timers: true });
        const page = emit('fetch', get('./', 'navigate', { resultingClientId: 'a' }));
        await tick();
        expire();
        slow.arrive();
        expect(await (await page.responded).text()).toBe('new page');
    });
});
