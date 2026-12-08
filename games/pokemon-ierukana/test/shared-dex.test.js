// 共有図鑑の画面側の決まり（public/js/shared-dex.js）と、API の呼び方（サーバーの handler をメモリの保存先でつなぐ）
import { describe, expect, it } from 'vitest';
import {
    cleanName, codeFromNumber, createDexApi, forgetCode, formatCode, importToDex, isCode, mergeEntries,
    normalizeCode, pollDelay, POLL_FAST_MS, POLL_MAX_MS, POLL_SLOW_MS, rememberCode, RECENT_MAX, stateFromEntries
} from '../public/js/shared-dex.js';
import { parseOldData } from '../public/js/old-data.js';
import { isComplete, judge, progress } from '../public/js/logic.js';
import { createDexHandler, MemoryDexStore } from '../../../server/src/dex.js';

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
    let seed = 1;
    const store = new MemoryDexStore();
    const handler = createDexHandler({
        store, now: () => time, log: () => {},
        randomBytes: size => Uint8Array.from({ length: size }, () => (seed = (seed * 75 + 74) % 65537) & 0xff),
        randomInt: n => (seed = (seed * 75 + 74) % 65537) % n
    });
    const api = createDexApi({ baseUrl: 'https://api.example/', fetch: fakeFetch(handler) });
    return { api, store, advance: ms => { time += ms; } };
}

describe('合言葉', () => {
    it('3桁の数字（001〜999）。全角数字・前後の空白を受け付け、1〜2桁は0で埋める', () => {
        expect(codeFromNumber(42)).toBe('042');
        expect(normalizeCode('042')).toBe('042');
        expect(normalizeCode(' 42 ')).toBe('042');
        expect(normalizeCode('０４２')).toBe('042');
        expect(normalizeCode('7')).toBe('007');
        expect(normalizeCode('999')).toBe('999');
        expect(normalizeCode('000')).toBeNull();
        expect(normalizeCode('1000')).toBeNull();
        expect(normalizeCode('4 2')).toBeNull();
        expect(normalizeCode('-42')).toBeNull();
        expect(normalizeCode('ABCD2345')).toBeNull();
        expect(normalizeCode(null)).toBeNull();
    });

    it('表示は常に3桁。前の8文字の形は合言葉とみなさない', () => {
        expect(formatCode('042')).toBe('042');
        expect(isCode('042')).toBe(true);
        expect(isCode('42')).toBe(false);
        expect(isCode('000')).toBe(false);
        expect(isCode('ABCD2345')).toBe(false);
        expect(rememberCode([{ code: 'ABCD2345' }, { code: '007' }], '042')).toEqual([{ code: '042' }, { code: '007' }]);
    });
});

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
        expect(state.answers[2].player).toBe('旧データ');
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

describe('読みに行く間隔と、最近の図鑑', () => {
    it('開いている間は5秒、2分変わらなければ10秒、隠れていれば止め、失敗が続けば伸ばす', () => {
        expect(pollDelay()).toBe(POLL_FAST_MS);
        expect(pollDelay({ idleMs: 3 * 60_000 })).toBe(POLL_SLOW_MS);
        expect(pollDelay({ hidden: true })).toBeNull();
        expect(pollDelay({ errors: 1 })).toBe(10_000);
        expect(pollDelay({ errors: 10 })).toBe(POLL_MAX_MS);
    });

    it('最近の図鑑は新しい順に、同じ合言葉は1つにして覚える', () => {
        let list = [];
        for (let i = 0; i < RECENT_MAX + 3; i += 1) list = rememberCode(list, codeFromNumber(i + 1), { count: i });
        expect(list).toHaveLength(RECENT_MAX);
        const first = list.at(-1).code;
        list = rememberCode(list, first, { count: 99 });
        expect(list[0]).toEqual({ code: first, count: 99 });
        expect(list.filter(item => item.code === first)).toHaveLength(1);
        expect(rememberCode(list, 'bad')).toBe(list);
        expect(forgetCode(list, first).some(item => item.code === first)).toBe(false);
    });
});

describe('API を通して（メモリの保存先）', () => {
    it('作って、答えて、ほかの人の答えを差分で読む', async () => {
        const { api, advance } = setup();
        const { code, key } = await api.create();
        expect(isCode(code)).toBe(true);
        expect(key).toMatch(/^[0-9a-f]{32}$/);
        const first = await api.get(code);
        expect(first).toMatchObject({ code, count: 0, importOpen: true, entries: [] });

        advance(60_000);
        expect(await api.answer(code, 25, 'さとし')).toMatchObject({ ok: true, entry: [25, 'さとし', expect.any(Number)] });
        // 同じポケモンをあとから答えた人は、先の人の答えを受け取る
        expect(await api.answer(String(Number(code)), 25, 'かすみ')).toMatchObject({ ok: false, entry: [25, 'さとし', expect.any(Number)] });

        advance(60_000);
        await api.answer(code, 4, 'たけし');
        const view = await api.get(code, first.updatedAt);
        expect(view.entries.map(e => e[0])).toEqual([4, 25]);
        expect(view.importOpen).toBe(false);
        expect(view.full).toBe(false);
        advance(60_000);
        await api.answer(code, 1, 'かすみ');
        // since の少し前（15秒）からを返す：直前の 4 は重なって届き、もっと前の 25 は届かない
        const later = await api.get(code, view.updatedAt);
        expect(later.entries.map(e => e[0])).toEqual([1, 4]);
    });

    it('旧データ1024件を塊に分けて新しい図鑑に移し、回答者名を残す', async () => {
        const { api } = setup();
        const old = { ok: true, room: 'みんな', answers: Array.from({ length: 1024 }, (_, i) => ({ no: i + 1, player: `人${i % 7}`, ts: new Date(Date.UTC(2024, 0, 1) + i * 60_000).toISOString() })) };
        const parsed = parseOldData(JSON.stringify(old));
        const { code, key } = await api.create();
        const progressLog = [];
        const counts = await importToDex(api, code, key, parsed.answers, { onProgress: p => progressLog.push(p.sent) });
        expect(counts).toEqual({ added: 1024, already: 0, invalid: 0 });
        expect(progressLog.at(-1)).toBe(1024);
        expect(progressLog.length).toBeGreaterThan(7);
        // もう一度送っても重複として数えるだけ
        expect(await importToDex(api, code, key, parsed.answers)).toEqual({ added: 0, already: 1024, invalid: 0 });

        const view = await api.get(code);
        const state = stateFromEntries(view.entries, view.createdAt);
        expect(state.answers).toHaveLength(1024);
        expect(state.answers[0]).toEqual({ no: 1, ts: Date.UTC(2024, 0, 1), player: '人0' });
        expect(isComplete(state)).toBe(false);
        await api.answer(code, 1025, 'さいご');
        expect(isComplete(stateFromEntries((await api.get(code)).entries))).toBe(true);
    });

    it('鍵がないと取り込めず、ふつうの答えが入ったあとは取り込めない', async () => {
        const { api } = setup();
        const { code, key } = await api.create();
        const chunk = { names: ['a'], items: [[1, 0, 1000]] };
        await expect(api.importChunk(code, '0'.repeat(32), chunk)).rejects.toMatchObject({ status: 403 });
        await api.answer(code, 4, 'さとし');
        await expect(api.importChunk(code, key, chunk)).rejects.toMatchObject({ status: 409 });
    });
});
