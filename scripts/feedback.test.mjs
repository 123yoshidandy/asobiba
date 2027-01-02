// 要望・不具合の受け付け（server/src/feedback.js）と、ページ（scripts/feedback/）のテスト
// 使い方: node --test scripts/feedback.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createFeedbackHandler, MemoryFeedbackStore, normalizeFeedback, cleanText, LIMITS, PER_IP_PER_DAY, ALL_PER_DAY } from '../server/src/feedback.js';
import { buildPayload, resolveApiUrl, submitFeedback } from './feedback/client.js';
import { feedbackPageHtml, readStatsUrl } from './feedback/page.mjs';
import { setStatsUrl } from './set-online-url.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const setup = (options = {}) => {
    const store = new MemoryFeedbackStore();
    let time = Date.parse('2026-12-08T03:00:00Z');
    let counter = 0;
    const handler = createFeedbackHandler({ store, now: () => time, randomId: () => String(++counter).padStart(8, '0'), log: () => {}, ...options });
    const post = (body, { ip = '203.0.113.1', raw } = {}) => handler({
        rawPath: '/feedback', requestContext: { http: { method: 'POST', sourceIp: ip } }, body: raw ?? JSON.stringify(body)
    });
    return { store, post, handler, advance: (ms) => { time += ms; } };
};
const stored = (store) => [...store.items.values()].filter((item) => item.pk.startsWith('FEEDBACK#'));

test('受け付けると、pending のまま保存し、30日で消える印を付ける', async () => {
    const { store, post } = setup();
    const response = await post({ title: ' 花火の  色 ', body: '見分けにくい', game: 'hanabi', kind: 'bug', contact: 'a@example.com', name: ' かずき ' });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body), { ok: true });
    assert.equal(response.headers['Access-Control-Allow-Origin'], '*');
    const [item] = stored(store);
    assert.match(item.pk, /^FEEDBACK#\d{13}-00000001$/);
    const { pk, createdAt, expiresAt, ...rest } = item;
    assert.deepEqual(rest, { status: 'pending', title: '花火の 色', body: '見分けにくい', game: 'hanabi', kind: 'bug', name: 'かずき' });
    assert.equal(expiresAt - Math.floor(createdAt / 1000), 30 * 24 * 60 * 60);
});

test('制御文字・向きを変える文字を取り除き、長さを切る（タイトルは1行にする）', () => {
    assert.equal(cleanText('a\u0000b‮c​d\u0007', 10), 'abcd');
    assert.equal(cleanText('1\n2\r\n3', 10, { oneLine: true }), '1 2 3');
    assert.equal(cleanText('a\r\nb\n\n\n\n\nc', 20), 'a\nb\n\n\nc');
    assert.equal([...cleanText('あ'.repeat(500), LIMITS.title)].length, LIMITS.title);
    const item = normalizeFeedback({ title: 'x', body: '𠮷'.repeat(5000) });
    assert.equal([...item.body].length, LIMITS.body);
});

test('形の違うものは400で断り、何も保存しない', async () => {
    const { store, post } = setup();
    for (const body of [{}, { title: '   ' }, { title: '\u0000\u0001' }, { title: 'x', game: '../a' }, { title: 'x', kind: 'evil' }, [], 'text']) {
        assert.equal((await post(body)).statusCode, 400, JSON.stringify(body));
    }
    assert.equal((await post(null, { raw: '{broken' })).statusCode, 400);
    assert.equal((await post(null, { raw: 'x'.repeat(13_000) })).statusCode, 400);
    assert.equal(stored(store).length, 0);
});

test('ハニーポットの欄に入っていたら、受け付けたふりをして保存しない', async () => {
    const { store, post } = setup();
    const response = await post({ title: '安い時計', website: 'http://spam.example' });
    assert.equal(response.statusCode, 200);
    assert.equal(store.items.size, 0);
});

test('同じ内容の送り直しは1件だけ。内容が違えば別の件', async () => {
    const { store, post } = setup();
    assert.deepEqual(JSON.parse((await post({ title: 'a', body: 'b' })).body), { ok: true });
    assert.deepEqual(JSON.parse((await post({ title: 'a', body: 'b' })).body), { ok: true, duplicate: true });
    await post({ title: 'a', body: 'c' });
    assert.equal(stored(store).length, 2);
});

test(`1つのIPは1日${PER_IP_PER_DAY}件まで。超えたら429で、日が変われば送れる。IPをそのまま保存しない`, async () => {
    const { store, post, advance } = setup();
    for (let i = 0; i < PER_IP_PER_DAY; i += 1) assert.equal((await post({ title: `t${i}` })).statusCode, 200);
    assert.equal((await post({ title: 'over' })).statusCode, 429);
    assert.equal((await post({ title: 'other' }, { ip: '203.0.113.2' })).statusCode, 200);
    assert.equal(stored(store).length, PER_IP_PER_DAY + 1);
    assert.ok(![...store.items.keys()].some((key) => key.includes('203.0.113')));
    advance(24 * 60 * 60 * 1000);
    assert.equal((await post({ title: 't5' })).statusCode, 200);
});

test(`全体も1日${ALL_PER_DAY}件まで（IPを変えても超えられない）`, async () => {
    const { post } = setup();
    for (let i = 0; i < ALL_PER_DAY; i += 1) assert.equal((await post({ title: `t${i}` }, { ip: `10.0.${Math.floor(i / 250)}.${i % 250}` })).statusCode, 200, String(i));
    assert.equal((await post({ title: 'over' }, { ip: '10.9.9.9' })).statusCode, 429);
});

test('OPTIONS は204、ほかの道・方法は404、保存先が壊れたら500', async () => {
    const { handler } = setup();
    assert.equal((await handler({ rawPath: '/feedback', requestContext: { http: { method: 'OPTIONS' } } })).statusCode, 204);
    assert.equal((await handler({ rawPath: '/feedback', requestContext: { http: { method: 'GET' } } })).statusCode, 404);
    assert.equal((await handler({ rawPath: '/other', requestContext: { http: { method: 'POST' } }, body: '{}' })).statusCode, 404);
    const broken = createFeedbackHandler({ store: { claimRate: async () => { throw new Error('boom'); } }, log: () => {} });
    assert.equal((await broken({ rawPath: '/feedback', requestContext: { http: { method: 'POST' } }, body: '{"title":"x"}' })).statusCode, 500);
});

test('本体の保存に失敗したら、二度押しの印も残さない（送り直しが「受け付け済み」で消えない）', async () => {
    let failOnce = true;
    const store = new MemoryFeedbackStore();
    const putAllUnique = store.putAllUnique.bind(store);
    store.putAllUnique = async (items) => {
        if (failOnce) { failOnce = false; throw new Error('write failed'); }
        return putAllUnique(items);
    };
    const { post } = setup({ store });
    assert.equal((await post({ title: 'a', body: 'b' })).statusCode, 500);
    assert.deepEqual(JSON.parse((await post({ title: 'a', body: 'b' })).body), { ok: true });
    assert.equal(stored(store).length, 1);
});

test('base64 の本文も読める', async () => {
    const { store, handler } = setup();
    const body = Buffer.from(JSON.stringify({ title: 'こんにちは' })).toString('base64');
    assert.equal((await handler({ rawPath: '/feedback', isBase64Encoded: true, requestContext: { http: { method: 'POST' } }, body })).statusCode, 200);
    assert.equal(stored(store)[0].title, 'こんにちは');
});

test('束ねた feedback-handler.mjs が、偽の DynamoDB の上で受け付けて、条件つきの書き込みで二度押しを防ぐ', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'web-games-feedback-'));
    after(() => rmSync(dir, { recursive: true, force: true }));
    await build({
        absWorkingDir: root, entryPoints: ['server/src/feedback-handler.js'], bundle: true, platform: 'node',
        format: 'esm', target: 'node22', external: ['@aws-sdk/*'], outfile: join(dir, 'dist', 'feedback-handler.mjs'), logLevel: 'warning'
    });
    const fakes = {
        'client-dynamodb': `export class DynamoDBClient {}
export class ConditionalCheckFailedException extends Error { constructor() { super('conditional'); this.name = 'ConditionalCheckFailedException'; } }
export class TransactionCanceledException extends Error { constructor(reasons) { super('canceled'); this.name = 'TransactionCanceledException'; this.CancellationReasons = reasons; } }`,
        'lib-dynamodb': `import { ConditionalCheckFailedException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
const items = (globalThis.__feedbackItems ??= new Map());
export class PutCommand { constructor(input) { this.input = input; } }
export class UpdateCommand { constructor(input) { this.input = input; } }
export class TransactWriteCommand { constructor(input) { this.input = input; } }
export const DynamoDBDocumentClient = { from: () => ({ async send(command) {
    if (command instanceof TransactWriteCommand) {
        const puts = command.input.TransactItems.map(({ Put }) => Put);
        const reasons = puts.map(({ Item }) => (items.has(Item.pk) ? { Code: 'ConditionalCheckFailed' } : { Code: 'None' }));
        if (reasons.some((reason) => reason.Code !== 'None')) throw new TransactionCanceledException(reasons);
        for (const { Item } of puts) items.set(Item.pk, Item);
        return {};
    }
    if (command instanceof PutCommand) {
        const { Item, ConditionExpression } = command.input;
        if (ConditionExpression === 'attribute_not_exists(pk)' && items.has(Item.pk)) throw new ConditionalCheckFailedException();
        items.set(Item.pk, Item); return {};
    }
    const { Key, ExpressionAttributeValues: v } = command.input;
    const item = items.get(Key.pk) ?? { pk: Key.pk };
    if (item.count !== undefined && item.count >= v[':limit']) throw new ConditionalCheckFailedException();
    items.set(Key.pk, { ...item, count: (item.count ?? 0) + v[':one'], expiresAt: v[':e'] }); return {};
} }) };`
    };
    for (const [name, source] of Object.entries(fakes)) {
        const pkg = join(dir, 'dist', 'node_modules', '@aws-sdk', name);
        mkdirSync(pkg, { recursive: true });
        writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: `@aws-sdk/${name}`, type: 'module', main: 'index.js' }));
        writeFileSync(join(pkg, 'index.js'), source);
    }
    process.env.FEEDBACK_TABLE_NAME = 'test';
    const { handler } = await import(pathToFileURL(join(dir, 'dist', 'feedback-handler.mjs')).href);
    const event = { rawPath: '/feedback', requestContext: { http: { method: 'POST', sourceIp: '198.51.100.7' } }, body: JSON.stringify({ title: '束ねた', game: 'azul' }) };
    assert.deepEqual(JSON.parse((await handler(event)).body), { ok: true });
    assert.deepEqual(JSON.parse((await handler(event)).body), { ok: true, duplicate: true });
    const items = globalThis.__feedbackItems;
    assert.equal([...items.keys()].filter((key) => key.startsWith('FEEDBACK#')).length, 1);
});

test('ページ：送り先を埋め込み、ハニーポットを見えない場所に置き、スマホ向けの設定がある', () => {
    const html = feedbackPageHtml({ apiUrl: 'https://api.example/' });
    assert.match(html, /data-api="https:\/\/api\.example\/"/);
    assert.match(html, /name="viewport"/);
    assert.match(html, /name="website"/);
    assert.match(html, /<script type="module" src="client\.js">/);
});

test('ページ：送り先は online-url.js の DEPLOYED_STATS_URL（URL を変えると、ページの送り先も変わる。#216）', (t) => {
    const root = mkdtempSync(join(tmpdir(), 'feedback-url-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const file = join(root, 'online-url.js');
    copyFileSync(new URL('../online-url.js', import.meta.url), file);
    assert.ok(feedbackPageHtml().includes(`data-api="${readStatsUrl()}"`));
    setStatsUrl({ root, url: 'https://new123.execute-api.ap-northeast-1.amazonaws.com' });
    assert.match(feedbackPageHtml({ apiUrl: readStatsUrl(file) }), /data-api="https:\/\/new123\.execute-api\.ap-northeast-1\.amazonaws\.com"/);
});

test('クライアント：送り先が空なら、通信せずに知らせる', async () => {
    const result = await submitFeedback('', { title: 't' }, () => assert.fail('送ってはいけない'));
    assert.equal(result.ok, false);
});

test('ページ：?embed=1 で見出しと戻るリンクを省く（ゲームの上のダイアログ用。#120）', () => {
    const html = feedbackPageHtml({ apiUrl: 'https://api.example/' });
    assert.match(html, /embed=1/);
    assert.match(html, /html\.embed h1, html\.embed \.links \{ display: none; \}/);
});

test('ページ：ゲームを選ぶ欄はなく、「このゲーム／全般」の2択（最初は隠す。?game= のときだけ出す）。連絡先と GitHub の案内はない（#131）', () => {
    const html = feedbackPageHtml({ apiUrl: 'https://api.example/', games: [{ game: 'azul', name: 'アズール' }, { game: 'hanabi', name: '花火<' }] });
    assert.doesNotMatch(html, /<select|name="game"/);
    assert.match(html, /<fieldset id="scope" hidden>/);
    assert.match(html, /name="scope" value="game" checked/);
    assert.match(html, /name="scope" value="general"/);
    assert.match(html, /data-games="\{&quot;azul&quot;:&quot;アズール&quot;,&quot;hanabi&quot;:&quot;花火&lt;&quot;\}"/);
    assert.doesNotMatch(html, /contact|連絡先|GitHub/);
});

test('クライアント：入力を整えて本文にし、タイトルなしは断る', () => {
    assert.equal(buildPayload({ title: '  ', body: 'x' }).error, 'タイトルを書いてください');
    const { error, payload } = buildPayload({ title: ' t ', body: ' b ', kind: 'hack', game: 'Bad Game', website: '', name: ' かずき ' });
    assert.equal(error, null);
    assert.deepEqual(payload, { title: 't', body: 'b', kind: 'other', game: '', name: 'かずき', website: '' });
});

test('クライアント：送れたら成功、断られたらサーバーの理由、通信できなければ入力を残す案内', async () => {
    const calls = [];
    const ok = await submitFeedback('https://api.example/', { title: 't' }, async (url, init) => { calls.push([url, init.method, init.body]); return { ok: true }; });
    assert.equal(ok.ok, true);
    assert.deepEqual(calls, [['https://api.example/feedback', 'POST', '{"title":"t"}']]);
    const limited = await submitFeedback('https://api.example', {}, async () => ({ ok: false, status: 429, json: async () => ({ error: '今日はこれ以上送れません' }) }));
    assert.deepEqual(limited, { ok: false, message: '今日はこれ以上送れません' });
    const down = await submitFeedback('https://api.example', {}, async () => { throw new TypeError('network'); });
    assert.equal(down.ok, false);
    assert.match(down.message, /通信できませんでした/);
});

test('要望ページの ?api= は、手元で試すときだけ使う', () => {
    const deployed = 'https://api.example/';
    const at = (hostname, api) => resolveApiUrl({ search: api ? `?api=${encodeURIComponent(api)}` : '', hostname, deployed });
    assert.equal(at('pages.example', ''), 'https://api.example');
    assert.equal(at('pages.example', 'https://evil.example'), 'https://api.example');
    assert.equal(at('pages.example', 'こわれた値'), 'https://api.example');
    assert.equal(at('pages.example', 'http://localhost:9999/'), 'http://localhost:9999');
    assert.equal(at('localhost', 'https://other.example'), 'https://other.example');
    assert.equal(at('127.0.0.1', 'http://192.0.2.1:8787'), 'http://192.0.2.1:8787');
});

test('クライアント：返事が来なければ打ち切り、届いたか分からないと伝える', { timeout: 2000 }, async () => {
    // 打ち切りの合図が来なければ、いつまでも返らない偽の通信
    const hang = (url, { signal } = {}) => new Promise((resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
    const alive = setTimeout(() => {}, 1500);
    const result = await Promise.race([
        submitFeedback('https://api.example', {}, hang, 20),
        new Promise((resolve) => setTimeout(() => resolve({ message: '返らない' }), 1000))
    ]);
    clearTimeout(alive);
    assert.equal(result.ok, false);
    assert.match(result.message, /送れたか確かめられませんでした/);
});
