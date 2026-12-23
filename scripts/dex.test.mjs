// ポケモンいえるかな の共有図鑑の API（server/src/dex.js・dex-store.js・dex-handler.js。docs/shared-dex.md）のテスト
// - handler の検証・先着・上限・TTL・大きさ・前の版の画面との互換を、メモリの保存先で確かめる（図鑑は1つだけで、合言葉はない）
// - 束ねた dex-handler.mjs（Lambda と同じもの）を、偽の @aws-sdk（DynamoDB の条件式・更新式を評価する。式 4KB・項目 400KB の上限も見る）で動かし、
//   手元の HTTP サーバー（scripts/dev-online.mjs の serveHttpApi）越しに、画面と同じ API の呼び方（shared-dex.js）で読み書きする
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
    createDexHandler, MemoryDexStore, LIMITS, DEX_TTL_SECONDS, DEX_EMPTY_TTL_SECONDS, SHARED_CODE, LEGACY_CODE, dexView, itemSize, topItemSize
} from '../server/src/dex.js';
import { serveHttpApi } from './dev-online.mjs';
import { createDexApi, stateFromEntries, MAX_NO, NAME_MAX } from '../games/pokemon-ierukana/public/js/shared-dex.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const T0 = Date.parse('2026-12-08T03:00:00Z');
const PK = `DEX#${SHARED_CODE}`;

const setup = () => {
    const store = new MemoryDexStore();
    let time = T0;
    const handler = createDexHandler({ store, now: () => time, log: () => {} });
    const call = (method, path, { body, query, ip = '203.0.113.1', raw } = {}) => handler({
        rawPath: path, queryStringParameters: query, requestContext: { http: { method, sourceIp: ip } },
        body: raw ?? (body === undefined ? '' : JSON.stringify(body))
    }).then((r) => ({ ...r, json: r.body ? JSON.parse(r.body) : null }));
    const answer = (no, name = 'a', ip) => call('POST', '/dex/answer', { body: { no, name }, ip });
    return { store, call, answer, advance: (ms) => { time += ms; }, now: () => time };
};

test('まだ答えがないときは、保存先に何も置かず、空の図鑑を返す（404 にしない）', async () => {
    const { call, store } = setup();
    const view = await call('GET', '/dex');
    assert.equal(view.statusCode, 200);
    assert.equal(view.json.count, 0);
    assert.deepEqual(view.json.entries, []);
    assert.equal(store.items.size, 0);
});

test('最初の答えで、固定の項目（DEX#shared）が作られ、期限が最後の書き込みから1年になる。以前の DEX#<合言葉> には触れない', async () => {
    const { call, answer, store, now } = setup();
    // 前の版の、合言葉ごとの図鑑（残っている項目）
    store.items.set('DEX#042', { pk: 'DEX#042', code: '042', createdAt: 1, updatedAt: 1, expiresAt: Math.floor(T0 / 1000) + 1000, rev: 3, plays: 3, importKey: 'k', e: { 7: ['むかし', 5] } });
    const before = structuredClone(store.items.get('DEX#042'));
    const res = await answer(25, 'さとし');
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json.entry.slice(0, 2), [25, 'さとし']);
    const item = store.items.get(PK);
    assert.equal(item.expiresAt, Math.floor(now() / 1000) + DEX_TTL_SECONDS);
    assert.equal(item.rev, 1);
    assert.deepEqual(store.items.get('DEX#042'), before);
    const view = (await call('GET', '/dex')).json;
    assert.equal(view.count, 1);
    assert.deepEqual(view.entries.map((e) => e.slice(0, 2)), [[25, 'さとし']]);
});

test('期限を過ぎてまだ消えていない図鑑は、ないことにする（空の図鑑を返し、次の答えで作り直す）', async () => {
    const { call, answer, store, now } = setup();
    store.items.set(PK, { pk: PK, code: SHARED_CODE, createdAt: 1, updatedAt: 1, expiresAt: Math.floor(now() / 1000) - 1, rev: 1, plays: 1, e: { 3: ['むかし', 1] } });
    assert.equal((await call('GET', '/dex')).json.count, 0);
    assert.equal((await answer(25, 'さとし')).json.ok, true);
    const item = store.items.get(PK);
    assert.deepEqual(Object.keys(item.e), ['25']);
    assert.equal(item.expiresAt, Math.floor(now() / 1000) + DEX_TTL_SECONDS);
});

test('前の版の画面との互換：code は無視して同じ図鑑を返し、POST /dex は図鑑を用意して LEGACY_CODE を返し、取り込みは 404', async () => {
    const { call, store, now } = setup();
    const made = await call('POST', '/dex', { body: {} });
    assert.equal(made.statusCode, 200);
    assert.equal(made.json.code, LEGACY_CODE);
    assert.match(made.json.code, /^\d{3}$/);
    assert.equal(store.items.get(PK).expiresAt, Math.floor(now() / 1000) + DEX_EMPTY_TTL_SECONDS);
    // もう一度呼んでも、作り直さない（答えを消さない）
    await call('POST', '/dex/answer', { body: { code: '042', no: 1, name: 'a' } });
    await call('POST', '/dex', { body: {} });
    assert.equal(store.items.get(PK).e['1'][0], 'a');
    // どの合言葉でも、形が変でも、同じ図鑑
    for (const code of ['042', '999', 'ABCD2345', '']) {
        const view = await call('GET', '/dex', { query: { code } });
        assert.equal(view.statusCode, 200);
        assert.equal(view.json.count, 1);
        assert.equal(view.json.importOpen, false);
    }
    const imported = await call('POST', '/dex/import', { body: { code: LEGACY_CODE, key: 'f'.repeat(32), names: ['a'], items: [[9, 0, 1]] } });
    assert.equal(imported.statusCode, 404);
    assert.equal(store.items.get(PK).e['9'], undefined);
});

test('図鑑全体の書き込みの上限：新しく置けた答えだけを数え、超えたら 429（残り分数つき）。1時間後は通る', async () => {
    const { call, answer, advance } = setup();
    const saved = LIMITS.writesPerDexPerHour;
    LIMITS.writesPerDexPerHour = 3;
    try {
        for (let no = 1; no <= 3; no += 1) assert.equal((await answer(no, 'a', `192.0.2.${no}`)).statusCode, 200);
        const over = await answer(4, 'a', '192.0.2.50');
        assert.equal(over.statusCode, 429);
        assert.match(over.json.error, /あと\d+分/);
        advance(3600_000);
        assert.equal((await answer(4, 'a', '192.0.2.50')).statusCode, 200);
    } finally {
        LIMITS.writesPerDexPerHour = saved;
    }
    assert.equal(LIMITS.writesPerDexPerHour, 600);
    assert.ok(call);
});

test('答え済みの番号を送り続けても、図鑑全体の上限は減らない（新しい答えが通る）。先着負けの返事は変わらない', async () => {
    const { answer } = setup();
    const saved = LIMITS.writesPerDexPerHour;
    LIMITS.writesPerDexPerHour = 3;
    try {
        assert.equal((await answer(25, 'さとし', '192.0.2.1')).statusCode, 200);
        for (let i = 0; i < 10; i += 1) {
            const res = await answer(25, 'いたずら', `192.0.2.${10 + i}`);
            assert.equal(res.statusCode, 200);
            assert.deepEqual([res.json.ok, res.json.entry[1]], [false, 'さとし']);
        }
        for (const no of [1, 2]) assert.equal((await answer(no, 'a', '192.0.2.99')).statusCode, 200);
        assert.equal((await answer(3, 'a', '192.0.2.99')).statusCode, 429);
    } finally {
        LIMITS.writesPerDexPerHour = saved;
    }
});

test('IP ごとの上限は、答え済みの番号を送るだけでも数える', async () => {
    const { answer } = setup();
    const saved = LIMITS.writesPerIpPerHour;
    LIMITS.writesPerIpPerHour = 3;
    try {
        await answer(25, 'a', '192.0.2.1');
        await answer(25, 'b', '192.0.2.1');
        await answer(25, 'b', '192.0.2.1');
        assert.equal((await answer(25, 'b', '192.0.2.1')).statusCode, 429);
        assert.equal((await answer(26, 'b', '192.0.2.2')).statusCode, 200);
    } finally {
        LIMITS.writesPerIpPerHour = saved;
    }
});

test('入力を確かめる：図鑑番号・名前・本文の形', async () => {
    const { call, answer } = setup();
    assert.equal((await answer(0)).statusCode, 400);
    assert.equal((await answer(MAX_NO + 1)).statusCode, 400);
    assert.equal((await answer(1.5)).statusCode, 400);
    assert.equal((await answer('1')).statusCode, 400);
    assert.equal((await answer(1, ' \u200b ')).statusCode, 400);
    assert.equal((await call('POST', '/dex/answer', { body: { no: 1 } })).statusCode, 400);
    assert.equal((await call('POST', '/dex/answer', { raw: '{bad' })).statusCode, 400);
    assert.equal((await call('POST', '/dex/answer', { raw: JSON.stringify({ no: 1, name: 'a', pad: 'x'.repeat(LIMITS.requestChars) }) })).statusCode, 400);
    assert.equal((await call('DELETE', '/dex')).statusCode, 404);
    assert.equal((await call('OPTIONS', '/dex/answer')).statusCode, 204);
    // 名前は20文字まで（制御文字を除く）
    const long = await answer(7, `\u0007${'あ'.repeat(30)}`);
    assert.equal(long.statusCode, 200);
    assert.equal([...long.json.entry[1]].length, NAME_MAX);
});

test('先着勝ち：同じ番号は最初の答えが残り、あとの人には先の答えを返す（同時でも1つだけ）', async () => {
    const { call, answer } = setup();
    const results = await Promise.all(['a', 'b', 'c', 'd'].map((name) => answer(150, name)));
    assert.equal(results.filter((r) => r.json.ok).length, 1);
    const winner = results.find((r) => r.json.ok).json.entry[1];
    for (const r of results) assert.deepEqual(r.json.entry.slice(0, 2), [150, winner]);
    const view = (await call('GET', '/dex')).json;
    assert.equal(view.count, 1);
    assert.deepEqual(view.entries.map((e) => e.slice(0, 2)), [[150, winner]]);
});

test('since があれば、その15秒前より後に置かれた答えだけを返す', async () => {
    const { call, answer, advance } = setup();
    await answer(1, 'a');
    advance(60_000);
    await answer(2, 'b');
    const since = (await call('GET', '/dex')).json.updatedAt;
    advance(10_000);
    await answer(3, 'c');
    const delta = (await call('GET', '/dex', { query: { since: String(since) } })).json;
    assert.deepEqual(delta.entries.map((e) => e[0]), [2, 3]);
    assert.equal(delta.full, false);
    assert.equal(delta.count, 3);
});

test('書き込みは IP ごとに1時間の上限があり、超えたら 429。別の IP・1時間後は通る', async () => {
    const { answer, advance } = setup();
    const saved = LIMITS.writesPerIpPerHour;
    LIMITS.writesPerIpPerHour = 3;
    try {
        for (let no = 1; no <= 3; no += 1) assert.equal((await answer(no)).statusCode, 200);
        assert.equal((await answer(4)).statusCode, 429);
        assert.equal((await answer(4, 'a', '203.0.113.9')).statusCode, 200);
        advance(3600_000);
        assert.equal((await answer(5)).statusCode, 200);
    } finally {
        LIMITS.writesPerIpPerHour = saved;
    }
});

test('大きさ：1025匹すべてに20文字（4バイトの字）の回答者名と置いた時刻が付いても、項目は 400KB より十分小さい', () => {
    const e = {};
    for (let no = 1; no <= MAX_NO; no += 1) e[String(no)] = ['𠮷'.repeat(NAME_MAX), 1_700_000_000_000 + no, 1_800_000_000_000 + no];
    const item = { pk: PK, code: SHARED_CODE, createdAt: T0, updatedAt: T0, expiresAt: 1_900_000_000, rev: 9999, plays: 9999, e };
    const size = topItemSize(item);
    assert.ok(size < 150_000, `項目の大きさ ${size} バイト`);
    assert.ok(itemSize('あ') === 3 && itemSize(12345) === 4);
    // 返す JSON も同じくらい（全部を読むのは開いたときの1回だけ）
    assert.ok(JSON.stringify(dexView(item)).length < 150_000);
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


test('束ねた Lambda を手元の HTTP 越しに：空の図鑑を開く → 答える → 差分を読む（偽の DynamoDB。合言葉なし）', async () => {
    const handler = await bundledHandler();
    const server = http.createServer(serveHttpApi(handler));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    after(() => new Promise((resolve) => server.close(resolve)));
    const api = createDexApi({ baseUrl: `http://127.0.0.1:${server.address().port}` });
    const fake = globalThis.__fakeDex;

    // まだ何もない：空の図鑑が返り、保存先にも何も置かれない
    const empty = await api.get();
    assert.equal(empty.count, 0);
    assert.equal(fake.items.has(PK), false);

    // 最初の答え：図鑑の項目が作られ、答えが入る
    const first = await api.answer(25, 'さとし');
    assert.equal(first.ok, true);
    const stored = fake.items.get(PK);
    assert.deepEqual(Object.keys(stored.e), ['25']);
    assert.ok(stored.expiresAt > Date.now() / 1000 + 364 * 24 * 3600);
    assert.ok(fake.sent.every((s) => s.input.TableName === 'DexTable-test'));
    assert.ok([...fake.items.keys()].every((pk) => pk === PK || pk.startsWith('DEXRATE#')));

    // 先着・差分
    const late = await api.answer(25, 'おそい');
    assert.deepEqual([late.ok, late.entry[1]], [false, 'さとし']);
    const full = await api.get();
    await api.answer(1, 'かすみ');
    const delta = await api.get(full.updatedAt);
    assert.ok(delta.entries.some((e) => e[0] === 1));
    assert.equal((await api.get()).count, 2);
    const state = stateFromEntries((await api.get()).entries, 0);
    assert.deepEqual(state.answers.map((a) => a.player).sort(), ['かすみ', 'さとし']);

    // 前の版の画面の呼び方（合言葉・作る）でも、同じ図鑑
    assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/dex?code=042`).then((r) => r.json())).count, 2);
    const made = await fetch(`http://127.0.0.1:${server.address().port}/dex`, { method: 'POST', body: '{}' }).then((r) => r.json());
    assert.equal(made.code, LEGACY_CODE);
    assert.equal(fake.items.get(PK).e['25'][0], 'さとし');
});

test('DynamoDB の答えの更新は、項目がなければ条件で落ち（attribute_exists）、あれば番号がなければ置く', async () => {
    const { answerUpdate } = await import(pathToFileURL(join(root, 'server', 'src', 'dex-store.js')).href).catch(() => ({}));
    if (!answerUpdate) return; // dex-store.js は @aws-sdk を import するので、手元に無ければ上の束ねたテストで確かめる
    const update = answerUpdate('t', SHARED_CODE, 5, ['a', 1], { at: 1, expiresAt: 2 });
    assert.equal(update.Key.pk, PK);
    assert.match(update.ConditionExpression, /attribute_exists\(pk\)/);
    assert.match(update.ConditionExpression, /attribute_not_exists\(#e\.#no\)/);
});
