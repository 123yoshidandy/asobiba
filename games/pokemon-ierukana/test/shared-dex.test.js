// 共有図鑑の画面側の決まり（public/js/shared-dex.js）と、API の呼び方（サーバーの handler をメモリの保存先でつなぐ）
import { describe, expect, it } from 'vitest';
import {
    cleanName, createDexApi, mergeEntries, pollDelay, POLL_FAST_MS, POLL_MAX_MS, POLL_SLOW_MS, stateFromEntries
} from '../public/js/shared-dex.js';
import { judge, progress } from '../public/js/logic.js';
import { createDexHandler, LEGACY_CODE, MemoryDexStore } from '../../../server/src/dex.js';

// fetch の代わりに、HTTP API と同じ形の event で handler を呼ぶ
function fakeFetch(handler, ip = '198.51.100.7') {
    return async (url, init = {}) => {
        const parsed = new URL(url);
        const result = await handler({
            rawPath: parsed.pathname,
            queryStringParameters: Object.fromEntries(parsed.searchParams),
            requestContext: { http: { method: init.method ?? 'GET', sourceIp: ip } },
            body: init.body ?? ''
        });
        return { ok: result.statusCode < 400, status: result.statusCode, json: async () => JSON.parse(result.body || 'null') };
    };
}

function setup() {
    let time = Date.parse('2026-12-08T03:00:00Z');
    const store = new MemoryDexStore();
    const handler = createDexHandler({ store, now: () => time, log: () => {} });
    const api = createDexApi({ baseUrl: 'https://api.example/', fetch: fakeFetch(handler) });
    return { api, handler, store, advance: ms => { time += ms; } };
}

describe('名前と状態', () => {
    it('名前から制御文字・ゼロ幅の文字を除き、20文字までにする', () => {
        expect(cleanName('  さと​し\u0007  ')).toBe('さとし');
        expect(cleanName('a  b\n c')).toBe('a b c');
        expect([...cleanName('あ'.repeat(30))]).toHaveLength(20);
        expect(cleanName(42)).toBe('');
    });

    it('答えの一覧から、時刻の順の全世代の状態を作る（logic.js の判定がそのまま使える）', () => {
        const state = stateFromEntries([[25, 'さとし', 2000], [1, 'かすみ', 1000], [9999, 'x', 1], [4, '', 3000]], 500);
        expect(state.mode).toBe('all');
        expect(state.answers.map(a => a.no)).toEqual([1, 25, 4]);
        expect(state.answers[2].player).toBe('名無し');
        expect(judge(state, 'ピカチュウ').kind).toBe('dup');
        expect(judge(state, 'ゼニガメ').kind).toBe('ok');
        expect(progress(state).done).toBe(3);
    });

    it('届いた答えは、先にある番号を変えずに足す（差分を重ねて受け取っても同じ）', () => {
        const table = new Map();
        expect(mergeEntries(table, [[1, 'a', 1], [2, 'b', 2]])).toHaveLength(2);
        expect(mergeEntries(table, [[2, 'c', 3], [3, 'd', 4], ['x'], null])).toEqual([[3, 'd', 4]]);
        expect(table.get(2)).toEqual([2, 'b', 2]);
    });
});

describe('読みに行く間隔', () => {
    it('開いている間は5秒、2分変わらなければ10秒、隠れていれば止め、失敗が続けば伸ばす', () => {
        expect(pollDelay()).toBe(POLL_FAST_MS);
        expect(pollDelay({ idleMs: 3 * 60_000 })).toBe(POLL_SLOW_MS);
        expect(pollDelay({ hidden: true })).toBeNull();
        expect(pollDelay({ errors: 1 })).toBe(10_000);
        expect(pollDelay({ errors: 10 })).toBe(POLL_MAX_MS);
    });
});

describe('API を通して（メモリの保存先）。図鑑は1つだけで、合言葉はない', () => {
    it('まだ答えがなくても空の図鑑が開け、答えて、ほかの人の答えを差分で読む', async () => {
        const { api, advance } = setup();
        const first = await api.get();
        expect(first).toMatchObject({ count: 0, entries: [], full: true });

        advance(60_000);
        expect(await api.answer(25, 'さとし')).toMatchObject({ ok: true, entry: [25, 'さとし', expect.any(Number)] });
        // 同じポケモンをあとから答えた人は、先の人の答えを受け取る
        expect(await api.answer(25, 'かすみ')).toMatchObject({ ok: false, entry: [25, 'さとし', expect.any(Number)] });

        const afterFirst = await api.get();
        advance(60_000);
        await api.answer(4, 'たけし');
        const view = await api.get(afterFirst.updatedAt);
        expect(view.entries.map(e => e[0])).toEqual([4, 25]);
        expect(view.full).toBe(false);
        advance(60_000);
        await api.answer(1, 'かすみ');
        // since の少し前（15秒）からを返す：直前の 4 は重なって届き、もっと前の 25 は届かない
        const later = await api.get(view.updatedAt);
        expect(later.entries.map(e => e[0])).toEqual([1, 4]);
        expect((await api.get()).count).toBe(3);
    });

    it('前の版の画面（合言葉つき・作成・取り込み）も壊れない：合言葉は無視して同じ図鑑を返し、取り込みは 404', async () => {
        const { api, handler } = setup();
        await api.answer(25, 'さとし');
        const old = createDexApi({ baseUrl: 'https://api.example', fetch: fakeFetch(handler) });
        const call = (method, path, body) => handler({
            rawPath: path, queryStringParameters: body?.query, requestContext: { http: { method, sourceIp: '203.0.113.9' } },
            body: body?.body ? JSON.stringify(body.body) : ''
        });
        const read = await call('GET', '/dex', { query: { code: '042' } });
        expect(JSON.parse(read.body)).toMatchObject({ code: LEGACY_CODE, count: 1, importOpen: false });
        const created = JSON.parse((await call('POST', '/dex', { body: {} })).body);
        expect(created.code).toBe(LEGACY_CODE);
        const placed = JSON.parse((await call('POST', '/dex/answer', { body: { code: '042', no: 4, name: 'かすみ' } })).body);
        expect(placed.ok).toBe(true);
        expect((await call('POST', '/dex/import', { body: { code: LEGACY_CODE, key: 'f'.repeat(32), names: ['a'], items: [[9, 0, 1]] } })).statusCode).toBe(404);
        expect((await old.get()).count).toBe(2);
    });
});

describe('返事が来ないとき', () => {
    it('時間で打ち切って、失敗にする', async () => {
        const hang = (url, { signal } = {}) => new Promise((resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
        const api = createDexApi({ baseUrl: 'https://api.example', fetch: hang, timeoutMs: 20 });
        await expect(api.answer(1, 'a')).rejects.toThrow('時間内に返事がありません');
    }, 1000);
});
