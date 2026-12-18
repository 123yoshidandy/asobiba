// ポケモンいえるかな の共有図鑑の API（server/src/dex.js・dex-store.js・dex-handler.js。docs/shared-dex.md）のテスト
// - handler の検証・先着・取り込み・上限・TTL・大きさを、メモリの保存先で確かめる
// - 束ねた dex-handler.mjs（Lambda と同じもの）を、偽の @aws-sdk（DynamoDB の条件式・更新式を評価する。式 4KB・項目 400KB の上限も見る）で動かし、
//   手元の HTTP サーバー（scripts/dev-online.mjs の serveHttpApi）越しに、画面と同じ API の呼び方（shared-dex.js）で1024件を取り込む
// 使い方: node --test scripts/dex.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import {
    createDexHandler, MemoryDexStore, LIMITS, DEX_TTL_SECONDS, DEX_EMPTY_TTL_SECONDS, dexView, itemSize, topItemSize, parseImportChunk, hashKey
} from '../server/src/dex.js';
import { serveHttpApi } from './dev-online.mjs';
import { createDexApi, importToDex, stateFromEntries, MAX_NO, NAME_MAX } from '../games/pokemon-ierukana/public/js/shared-dex.js';
import { parseOldData, importChunks, IMPORT_MAX_ITEMS } from '../games/pokemon-ierukana/public/js/old-data.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const T0 = Date.parse('2026-12-08T03:00:00Z');

const setup = () => {
    const store = new MemoryDexStore();
    let time = T0;
    let counter = 0;
    const handler = createDexHandler({
        store, now: () => time, log: () => {},
        randomBytes: (size) => Uint8Array.from({ length: size }, (_, i) => (++counter * 37 + i * 11) & 0xff),
        randomInt: (n) => (++counter * 7919) % n
    });
    const call = (method, path, { body, query, ip = '203.0.113.1', raw } = {}) => handler({
        rawPath: path, queryStringParameters: query, requestContext: { http: { method, sourceIp: ip } },
        body: raw ?? (body === undefined ? '' : JSON.stringify(body))
    }).then((r) => ({ ...r, json: r.body ? JSON.parse(r.body) : null }));
    const create = async (ip) => (await call('POST', '/dex', { body: {}, ip })).json;
    return { store, call, create, advance: (ms) => { time += ms; }, now: () => time };
};

test('作ると、合言葉と取り込みの鍵を返し、鍵は hash だけを置く。作った時点では7日で消える印を付ける', async () => {
    const { store, call } = setup();
    const res = await call('POST', '/dex', { body: {} });
    assert.equal(res.statusCode, 200);
    assert.match(res.json.code, /^\d{3}$/);
    assert.notEqual(res.json.code, '000');
    assert.match(res.json.key, /^[0-9a-f]{32}$/);
    assert.equal(res.headers['Access-Control-Allow-Origin'], '*');
    const item = store.items.get(`DEX#${res.json.code}`);
    assert.equal(item.importKey, hashKey(res.json.key));
    assert.notEqual(item.importKey, res.json.key);
    assert.equal(item.expiresAt, Math.floor(T0 / 1000) + DEX_EMPTY_TTL_SECONDS);
    assert.equal(DEX_EMPTY_TTL_SECONDS, 7 * 24 * 60 * 60);
    const view = await call('GET', '/dex', { query: { code: res.json.code } });
    assert.equal(view.statusCode, 200);
    assert.equal(view.body.includes(res.json.key), false);
    assert.equal(view.body.includes(item.importKey), false);
});

test('作るときは空いている番号から選び、期限を過ぎた番号は使い回し、全部使われていたら 409', async () => {
    const { store, call, now } = setup();
    const live = Math.floor(now() / 1000) + 1000;
    // 001〜999 のうち 200 は空き、200（301〜500）は期限切れでまだ消えていない、残りは使用中
    const free = new Set();
    for (let n = 1; n <= 999; n += 1) {
        if (n <= 200) { free.add(String(n).padStart(3, '0')); continue; }
        const code = String(n).padStart(3, '0');
        store.items.set(`DEX#${code}`, { pk: `DEX#${code}`, code, expiresAt: n > 300 && n <= 500 ? live - 2000 : live, e: {} });
    }
    const made = [];
    for (let i = 0; i < 5; i += 1) {
        const res = await call('POST', '/dex', { body: {}, ip: `198.51.100.${i + 20}` });
        assert.equal(res.statusCode, 200);
        made.push(res.json.code);
    }
    assert.equal(new Set(made).size, 5);
    for (const code of made) {
        const n = Number(code);
        assert.ok(free.has(code) || (n > 300 && n <= 500), code);
        assert.equal(store.items.get(`DEX#${code}`).rev, 0);
        assert.equal(store.items.get(`DEX#${code}`).expiresAt, Math.floor(now() / 1000) + DEX_EMPTY_TTL_SECONDS);
    }
});

test('全部使われていたら 409。空きの探しは createAttempts 回で打ち切り、同じ番号を二度試さない', async () => {
    const { store, call, now } = setup();
    const live = Math.floor(now() / 1000) + 1000;
    for (let n = 1; n <= 999; n += 1) {
        const code = String(n).padStart(3, '0');
        store.items.set(`DEX#${code}`, { pk: `DEX#${code}`, code, expiresAt: live, e: {} });
    }
    const tried = [];
    const create = store.create.bind(store);
    store.create = (item, options) => { tried.push(item.code); return create(item, options); };
    const full = await call('POST', '/dex', { body: {}, ip: '198.51.100.30' });
    assert.equal(full.statusCode, 409);
    assert.match(full.json.error, /すべて使われています/);
    assert.equal(LIMITS.createAttempts, 30);
    assert.equal(tried.length, LIMITS.createAttempts);
    assert.equal(new Set(tried).size, tried.length);
});

test('空きが多いとき、作成は1回の書き込みで決まる', async () => {
    const { store, call } = setup();
    let count = 0;
    const create = store.create.bind(store);
    store.create = (item, options) => { count += 1; return create(item, options); };
    assert.equal((await call('POST', '/dex', { body: {} })).statusCode, 200);
    assert.equal(count, 1);
});

test('期限を過ぎてまだ消えていない図鑑は、見つからないことにする', async () => {
    const { store, call, now } = setup();
    store.items.set('DEX#077', { pk: 'DEX#077', code: '077', expiresAt: Math.floor(now() / 1000) - 1, e: {} });
    assert.equal((await call('GET', '/dex', { query: { code: '77' } })).statusCode, 404);
});

test('答えると、期限を最後の書き込みから1年に延ばす（空の図鑑の7日から）', async () => {
    const { store, call, create, advance, now } = setup();
    const { code } = await create();
    assert.equal(store.items.get(`DEX#${code}`).expiresAt, Math.floor(now() / 1000) + DEX_EMPTY_TTL_SECONDS);
    advance(5 * 24 * 3600 * 1000);
    await call('POST', '/dex/answer', { body: { code, no: 25, name: 'さとし' } });
    const item = store.items.get(`DEX#${code}`);
    assert.equal(item.updatedAt, now());
    assert.equal(item.expiresAt, Math.floor(now() / 1000) + DEX_TTL_SECONDS);
});

test('合言葉ごとの書き込みの上限：新しく置けた答えだけを数え、超えたら 429（残り分数つき）。別の合言葉・1時間後は通る', async () => {
    const { call, create, advance } = setup();
    const a = (await create('198.51.100.1')).code;
    const b = (await create('198.51.100.2')).code;
    const saved = LIMITS.writesPerCodePerHour;
    LIMITS.writesPerCodePerHour = 3;
    try {
        for (let no = 1; no <= 3; no += 1) assert.equal((await call('POST', '/dex/answer', { body: { code: a, no, name: 'a' }, ip: `192.0.2.${no}` })).statusCode, 200);
        const over = await call('POST', '/dex/answer', { body: { code: a, no: 4, name: 'a' }, ip: '192.0.2.50' });
        assert.equal(over.statusCode, 429);
        assert.match(over.json.error, /あと\d+分/);
        assert.equal((await call('POST', '/dex/answer', { body: { code: b, no: 4, name: 'a' }, ip: '192.0.2.50' })).statusCode, 200);
        advance(3600_000);
        assert.equal((await call('POST', '/dex/answer', { body: { code: a, no: 4, name: 'a' }, ip: '192.0.2.50' })).statusCode, 200);
    } finally {
        LIMITS.writesPerCodePerHour = saved;
    }
    assert.equal(LIMITS.writesPerCodePerHour, 600);
    assert.equal(LIMITS.writesPerIpPerHour, 1200);
});

test('答え済みの番号を送り続けても、合言葉ごとの上限は減らない（持ち主の新しい答えが通る）。先着負けの返事は変わらない', async () => {
    const { call, create } = setup();
    const { code } = await create('198.51.100.1');
    const saved = LIMITS.writesPerCodePerHour;
    LIMITS.writesPerCodePerHour = 3;
    try {
        assert.equal((await call('POST', '/dex/answer', { body: { code, no: 25, name: 'さとし' }, ip: '192.0.2.1' })).statusCode, 200);
        for (let i = 0; i < 20; i += 1) {
            const res = await call('POST', '/dex/answer', { body: { code, no: 25, name: 'いたずら' }, ip: `192.0.2.${10 + i}` });
            assert.equal(res.statusCode, 200);
            assert.equal(res.json.ok, false);
            assert.equal(res.json.entry[1], 'さとし');
        }
        for (const no of [1, 2]) assert.equal((await call('POST', '/dex/answer', { body: { code, no, name: 'a' }, ip: '192.0.2.99' })).statusCode, 200);
        assert.equal((await call('POST', '/dex/answer', { body: { code, no: 3, name: 'a' }, ip: '192.0.2.99' })).statusCode, 429);
    } finally {
        LIMITS.writesPerCodePerHour = saved;
    }
});

test('IP ごとの上限は、答え済みの番号を送るだけでも数える', async () => {
    const { call, create } = setup();
    const { code } = await create('198.51.100.1');
    const saved = LIMITS.writesPerIpPerHour;
    LIMITS.writesPerIpPerHour = 3;
    try {
        await call('POST', '/dex/answer', { body: { code, no: 25, name: 'a' }, ip: '192.0.2.1' });
        await call('POST', '/dex/answer', { body: { code, no: 25, name: 'b' }, ip: '192.0.2.1' });
        await call('POST', '/dex/answer', { body: { code, no: 25, name: 'b' }, ip: '192.0.2.1' });
        assert.equal((await call('POST', '/dex/answer', { body: { code, no: 25, name: 'b' }, ip: '192.0.2.1' })).statusCode, 429);
    } finally {
        LIMITS.writesPerIpPerHour = saved;
    }
});

test('入力を確かめる：合言葉・図鑑番号・名前・本文の形', async () => {
    const { call, create } = setup();
    const { code } = await create();
    const answer = (body) => call('POST', '/dex/answer', { body });
    assert.equal((await answer({ code: 'XXXX', no: 1, name: 'a' })).statusCode, 400);
    assert.equal((await answer({ code, no: 0, name: 'a' })).statusCode, 400);
    assert.equal((await answer({ code, no: MAX_NO + 1, name: 'a' })).statusCode, 400);
    assert.equal((await answer({ code, no: 1.5, name: 'a' })).statusCode, 400);
    assert.equal((await answer({ code, no: '1', name: 'a' })).statusCode, 400);
    assert.equal((await answer({ code, no: 1, name: ' ​ ' })).statusCode, 400);
    assert.equal((await answer({ code, no: 1 })).statusCode, 400);
    assert.equal((await call('POST', '/dex/answer', { raw: '{bad' })).statusCode, 400);
    assert.equal((await call('POST', '/dex/answer', { raw: JSON.stringify({ code, no: 1, name: 'a', pad: 'x'.repeat(LIMITS.requestChars) }) })).statusCode, 400);
    assert.equal((await call('GET', '/dex', { query: { code: '999' } })).statusCode, 404);
    assert.equal((await call('GET', '/dex', { query: { code: '000' } })).statusCode, 400);
    assert.equal((await call('GET', '/dex', { query: { code: 'ABCD2345' } })).statusCode, 400);
    assert.equal((await answer({ code: '999', no: 1, name: 'a' })).statusCode, 404);
    assert.equal((await call('GET', '/dex', { query: {} })).statusCode, 400);
    assert.equal((await call('DELETE', '/dex')).statusCode, 404);
    assert.equal((await call('OPTIONS', '/dex/answer')).statusCode, 204);
    // 名前は20文字まで（制御文字を除く）
    const long = await answer({ code, no: 7, name: `\u0007${'あ'.repeat(30)}` });
    assert.equal(long.statusCode, 200);
    assert.equal([...long.json.entry[1]].length, NAME_MAX);
});

test('先着勝ち：同じ番号は最初の答えが残り、あとの人には先の答えを返す（同時でも1つだけ）', async () => {
    const { call, create } = setup();
    const { code } = await create();
    const results = await Promise.all(['a', 'b', 'c', 'd'].map((name) => call('POST', '/dex/answer', { body: { code, no: 150, name } })));
    assert.equal(results.filter((r) => r.json.ok).length, 1);
    const winner = results.find((r) => r.json.ok).json.entry[1];
    for (const r of results) assert.deepEqual(r.json.entry.slice(0, 2), [150, winner]);
    const view = (await call('GET', '/dex', { query: { code } })).json;
    assert.equal(view.count, 1);
    assert.deepEqual(view.entries.map((e) => e.slice(0, 2)), [[150, winner]]);
});

test('since があれば、その15秒前より後に置かれた答えだけを返す', async () => {
    const { call, create, advance } = setup();
    const { code } = await create();
    await call('POST', '/dex/answer', { body: { code, no: 1, name: 'a' } });
    advance(60_000);
    await call('POST', '/dex/answer', { body: { code, no: 2, name: 'b' } });
    const since = (await call('GET', '/dex', { query: { code } })).json.updatedAt;
    advance(10_000);
    await call('POST', '/dex/answer', { body: { code, no: 3, name: 'c' } });
    const delta = (await call('GET', '/dex', { query: { code, since: String(since) } })).json;
    assert.deepEqual(delta.entries.map((e) => e[0]), [2, 3]);
    assert.equal(delta.full, false);
    assert.equal(delta.count, 3);
});

test('書き込みは IP ごとに1時間の上限、図鑑を作るのは1日の上限があり、超えたら 429', async () => {
    const { call, create, advance } = setup();
    const { code } = await create('198.51.100.1');
    const saved = LIMITS.writesPerIpPerHour;
    LIMITS.writesPerIpPerHour = 3;
    try {
        for (let no = 1; no <= 3; no += 1) assert.equal((await call('POST', '/dex/answer', { body: { code, no, name: 'a' } })).statusCode, 200);
        assert.equal((await call('POST', '/dex/answer', { body: { code, no: 4, name: 'a' } })).statusCode, 429);
        assert.equal((await call('POST', '/dex/answer', { body: { code, no: 4, name: 'a' }, ip: '203.0.113.9' })).statusCode, 200);
        advance(3600_000);
        assert.equal((await call('POST', '/dex/answer', { body: { code, no: 5, name: 'a' } })).statusCode, 200);
    } finally {
        LIMITS.writesPerIpPerHour = saved;
    }
    for (let i = 1; i < LIMITS.createsPerIpPerDay; i += 1) assert.equal((await call('POST', '/dex', { body: {}, ip: '198.51.100.1' })).statusCode, 200);
    assert.equal((await call('POST', '/dex', { body: {}, ip: '198.51.100.1' })).statusCode, 429);
});

test('取り込み：塊の形を確かめ、1件ずつの不正と塊の中の重複を数え、鍵とふつうの答えの有無で受け付けを決める', async () => {
    const { call, create, store } = setup();
    const { code, key } = await create();
    const send = (body) => call('POST', '/dex/import', { body: { code, key, ...body } });
    assert.equal((await send({ names: [], items: [[1, 0, 1]] })).statusCode, 400);
    assert.equal((await send({ names: Array(33).fill('a'), items: [[1, 0, 1]] })).statusCode, 400);
    assert.equal((await send({ names: ['a'], items: [] })).statusCode, 400);
    assert.equal((await send({ names: ['a'], items: Array.from({ length: IMPORT_MAX_ITEMS + 1 }, (_, i) => [i + 1, 0, 1]) })).statusCode, 400);
    const res = await send({
        names: ['ピカ', ''],
        items: [[1, 0, 1000], [1, 1, 2000], [2, 1, 3000], [0, 0, 1], [2000, 0, 1], [3, 5, 1], [4, 0, Date.UTC(2200, 0, 1)], [5, 0, -1], 'x']
    });
    assert.deepEqual(res.json, { ok: true, added: 2, already: 1, invalid: 6 });
    const item = store.items.get(`DEX#${code}`);
    assert.deepEqual(item.e['1'].slice(0, 2), ['ピカ', 1000]);
    assert.deepEqual(item.e['2'].slice(0, 2), ['旧データ', 3000]);
    assert.equal(item.plays, 0);
    // 2回目は重複として数える
    assert.deepEqual((await send({ names: ['x'], items: [[1, 0, 5], [6, 0, 5]] })).json, { ok: true, added: 1, already: 1, invalid: 0 });
    // 鍵が違う・ない
    assert.equal((await call('POST', '/dex/import', { body: { code, key: 'f'.repeat(32), names: ['a'], items: [[9, 0, 1]] } })).statusCode, 403);
    assert.equal((await call('POST', '/dex/import', { body: { code, names: ['a'], items: [[9, 0, 1]] } })).statusCode, 403);
    // ふつうの答えが入ったら、もう取り込めない
    await call('POST', '/dex/answer', { body: { code, no: 25, name: 'さとし' } });
    assert.equal((await send({ names: ['a'], items: [[9, 0, 1]] })).statusCode, 409);
    assert.equal((await call('GET', '/dex', { query: { code } })).json.importOpen, false);
});

test('取り込みの途中にほかの書き込みが重なっても、先の答えを上書きしない', async () => {
    const { call, create, store } = setup();
    const { code, key } = await create();
    // 読んだあと・置く前に、同じ番号が別の取り込みで置かれた（rev が進む）ことにする
    const original = store.putImported.bind(store);
    let raced = false;
    store.putImported = async (c, entries, options) => {
        if (!raced) {
            raced = true;
            await original(c, [[10, ['先の人', 1, 1]]], options);
        }
        return original(c, entries, options);
    };
    const res = await call('POST', '/dex/import', { body: { code, key, names: ['後の人'], items: [[10, 0, 2], [11, 0, 2]] } });
    assert.deepEqual(res.json, { ok: true, added: 1, already: 1, invalid: 0 });
    assert.equal(store.items.get(`DEX#${code}`).e['10'][0], '先の人');
});

test('大きさ：1025匹すべてに20文字（4バイトの字）の回答者名と取り込みの時刻が付いても、項目は 400KB より十分小さい', () => {
    const e = {};
    for (let no = 1; no <= MAX_NO; no += 1) e[String(no)] = ['𠮷'.repeat(NAME_MAX), 1_700_000_000_000 + no, 1_800_000_000_000 + no];
    const item = { pk: 'DEX#999', code: '999', createdAt: T0, updatedAt: T0, expiresAt: 1_900_000_000, rev: 9999, plays: 9999, importKey: 'f'.repeat(64), e };
    const size = topItemSize(item);
    assert.ok(size < 150_000, `項目の大きさ ${size} バイト`);
    assert.ok(itemSize('あ') === 3 && itemSize(12345) === 4);
    // 返す JSON も同じくらい（全部を読むのは開いたときの1回だけ）
    assert.ok(JSON.stringify(dexView(item)).length < 150_000);
});

test('parseImportChunk は、塊の候補を「番号・[名前, 時刻, 置いた時刻]」で返す', () => {
    const parsed = parseImportChunk({ names: ['a'], items: [[3, 0, 1234.9]] }, 99);
    assert.deepEqual(parsed, { candidates: [[3, ['a', 1234, 99]]], invalid: 0, already: 0 });
});

// ===== 束ねた Lambda（dex-handler.mjs）を、偽の DynamoDB で =====

// 偽の @aws-sdk：Get・Put・Update を、条件式（attribute_exists・attribute_not_exists・=・<、AND・OR）と
// 更新式（SET a.b = :v, …・ADD c :v, …）を評価してまねる。式は 4KB、項目は 400KB を超えたら ValidationException
const FAKE_AWS_SDK = {
    'client-dynamodb': `
export class DynamoDBClient {}
export class ConditionalCheckFailedException extends Error {
    constructor(message = 'The conditional request failed') { super(message); this.name = 'ConditionalCheckFailedException'; }
}
`,
    'lib-dynamodb': `
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
const fake = (globalThis.__fakeDex ??= { items: new Map(), sent: [] });
class Command { constructor(input) { this.input = input; } }
export class GetCommand extends Command {}
export class PutCommand extends Command {}
export class UpdateCommand extends Command {}
const invalid = (message) => Object.assign(new Error(message), { name: 'ValidationException' });
const pathOf = (path, names) => path.split('.').map((part) => (part.startsWith('#') ? names[part] : part));
const read = (item, parts) => parts.reduce((value, key) => (value == null ? undefined : value[key]), item);
const check = (item, expression, names = {}, values = {}) => {
    if (!expression) return true;
    if (expression.length > 4096) throw invalid('expression too long');
    return expression.split(' OR ').some((any) => any.split(' AND ').every((atom) => {
        let m;
        if ((m = atom.match(/^attribute_exists\\((.+)\\)$/))) return read(item, pathOf(m[1], names)) !== undefined;
        if ((m = atom.match(/^attribute_not_exists\\((.+)\\)$/))) return read(item, pathOf(m[1], names)) === undefined;
        if ((m = atom.match(/^(\\S+) (=|<) (:\\w+)$/))) {
            const left = read(item, pathOf(m[1], names));
            return m[2] === '=' ? left === values[m[3]] : left !== undefined && left < values[m[3]];
        }
        throw invalid('unknown condition ' + atom);
    }));
};
const size = (value) => Buffer.byteLength(JSON.stringify(value));
const run = async (command) => {
    const input = structuredClone(command.input);
    fake.sent.push({ type: command.constructor.name, input });
    const current = fake.items.get(input.Key?.pk ?? input.Item?.pk);
    if (command instanceof GetCommand) return { Item: current && structuredClone(current) };
    if (!check(current ?? {}, input.ConditionExpression, input.ExpressionAttributeNames, input.ExpressionAttributeValues)) {
        throw new ConditionalCheckFailedException();
    }
    if (command instanceof PutCommand) {
        fake.items.set(input.Item.pk, input.Item);
        return {};
    }
    const { UpdateExpression: expression, ExpressionAttributeNames: names, ExpressionAttributeValues: values } = input;
    if (expression.length > 4096) throw invalid('expression too long');
    const item = structuredClone(current ?? { ...input.Key });
    const [, sets, adds] = expression.match(/^SET (.+?)(?: ADD (.+))?$/);
    for (const part of sets.split(', ')) {
        const [path, value] = part.split(' = ');
        const parts = pathOf(path, names);
        const parent = read(item, parts.slice(0, -1));
        if (parent === undefined || typeof parent !== 'object') throw invalid('The document path provided in the update expression is invalid for update');
        parent[parts.at(-1)] = structuredClone(values[value]);
    }
    for (const part of (adds ?? '').split(', ').filter(Boolean)) {
        const [path, value] = part.split(' ');
        const [name] = pathOf(path, names);
        item[name] = (item[name] ?? 0) + values[value];
    }
    if (size(item) > 400 * 1024) throw invalid('Item size has exceeded the maximum allowed size');
    fake.items.set(item.pk, item);
    return {};
};
export const DynamoDBDocumentClient = { from: () => ({ send: run }) };
`
};

const dir = mkdtempSync(join(tmpdir(), 'dex-bundle-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const bundledHandler = async () => {
    await build({
        absWorkingDir: root, entryPoints: ['server/src/dex-handler.js'], bundle: true, platform: 'node', format: 'esm',
        target: 'node22', external: ['@aws-sdk/*'], outfile: join(dir, 'dex-handler.mjs'), logLevel: 'warning'
    });
    for (const [name, source] of Object.entries(FAKE_AWS_SDK)) {
        const pkg = join(dir, 'node_modules', '@aws-sdk', name);
        mkdirSync(pkg, { recursive: true });
        writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: `@aws-sdk/${name}`, type: 'module', main: 'index.js' }));
        writeFileSync(join(pkg, 'index.js'), source);
    }
    process.env.DEX_TABLE_NAME = 'DexTable-test';
    return (await import(pathToFileURL(join(dir, 'dex-handler.mjs')).href)).handler;
};

test('束ねた Lambda を手元の HTTP 越しに：作る → 1024件を塊で取り込む → 答える → 差分を読む（偽の DynamoDB）', async () => {
    const handler = await bundledHandler();
    const server = http.createServer(serveHttpApi(handler));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    after(() => new Promise((resolve) => server.close(resolve)));
    const api = createDexApi({ baseUrl: `http://127.0.0.1:${server.address().port}` });

    const { code, key } = await api.create();
    const answers = Array.from({ length: 1024 }, (_, i) => ({ no: i + 1, player: `旧版の人${i % 40}`, ts: Date.UTC(2023, 5, 1) + i * 3600_000 }));
    const { answers: parsed } = parseOldData(JSON.stringify({ ok: true, room: '0000', answers: answers.map((a) => ({ ...a, ts: new Date(a.ts).toISOString() })) }));
    const chunks = importChunks(parsed);
    const counts = await importToDex(api, code, key, parsed);
    assert.deepEqual(counts, { added: 1024, already: 0, invalid: 0 });

    const fake = globalThis.__fakeDex;
    const updates = fake.sent.filter((s) => s.type === 'UpdateCommand' && s.input.Key.pk === `DEX#${code}`);
    assert.equal(updates.length, chunks.length);
    assert.ok(updates.every((u) => u.input.UpdateExpression.length < 4096 && u.input.ConditionExpression.includes('#r = :rev')));
    assert.ok(fake.sent.every((s) => s.input.TableName === 'DexTable-test'));
    const stored = fake.items.get(`DEX#${code}`);
    assert.equal(Object.keys(stored.e).length, 1024);
    assert.equal(stored.rev, chunks.length);
    assert.ok(Buffer.byteLength(JSON.stringify(stored)) < 100_000);

    const full = await api.get(code);
    const state = stateFromEntries(full.entries, full.createdAt);
    assert.equal(state.answers.length, 1024);
    assert.deepEqual(state.answers[0], { no: 1, ts: Date.UTC(2023, 5, 1), player: '旧版の人0' });
    assert.equal(full.importOpen, true);

    // 取り込みのあとのふつうの答え：先着、重複、閉じた取り込み
    assert.equal((await api.answer(code, 1025, 'さいご')).ok, true);
    const late = await api.answer(code, 1, 'おそい');
    assert.deepEqual([late.ok, late.entry[1]], [false, '旧版の人0']);
    await assert.rejects(api.importChunk(code, key, chunks[0]), (error) => error.status === 409);
    const delta = await api.get(code, full.updatedAt);
    // 実時間で流すので、取り込みから15秒の重なりの中にある答えもまとめて届く（画面は番号で重ねて足す）
    assert.deepEqual(delta.entries.map((e) => e[0]).includes(1025), true);
    assert.equal((await api.get(code)).count, 1025);
    assert.ok(fake.items.get(`DEX#${code}`).expiresAt > Date.now() / 1000 + 364 * 24 * 3600);
});

test('式の長さ：1つの塊の上限（200件）でも、更新式は 4KB に収まる', async () => {
    const { importUpdate } = await import(pathToFileURL(join(root, 'server', 'src', 'dex-store.js')).href).catch(() => ({}));
    // dex-store.js は @aws-sdk を import するので、手元に無ければ束ねたものの記録（上のテスト）で確かめる
    if (!importUpdate) {
        const entries = Array.from({ length: IMPORT_MAX_ITEMS }, (_, i) => `#e.#n${i} = :v${i}`).join(', ');
        assert.ok(`SET ${entries}, #u = :at, #x = :exp ADD #r :one`.length < 4096);
        return;
    }
    const update = importUpdate('t', '999', Array.from({ length: IMPORT_MAX_ITEMS }, (_, i) => [i + 1, ['a', 1]]), { rev: 0, keyHash: 'k', at: 1, expiresAt: 1 });
    assert.ok(update.UpdateExpression.length < 4096);
});
