// 受け付けを Issue にする処理（scripts/feedback-to-issues.mjs）のテスト。偽の保存先と偽の GitHub で動かす
// 使い方: node --test scripts/feedback-to-issues.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { issueFromFeedback, syncFeedback, gameNameOf, AwsCliFeedbackStore, githubCreateIssue, ensureLabel, FEEDBACK_LABEL, OWNER_NAME, MAX_PER_RUN } from './feedback-to-issues.mjs';

const item = (n, extra = {}) => ({ pk: `FEEDBACK#${String(n).padStart(13, '0')}-aaaaaaaa`, status: 'pending', title: `題${n}`, body: `本文${n}`, game: '', kind: 'request', contact: '', createdAt: n, ...extra });

class FakeStore {
    constructor(items) { this.items = items; this.done = []; }
    async listPending() { return this.items.filter((i) => i.status === 'pending' && !this.done.some(([pk]) => pk === i.pk)); }
    async markDone(pk, number) { this.done.push([pk, number]); }
}

test('タイトルは「[ゲーム名] 題」（接頭辞なし）。ゲームがなければ題だけ', () => {
    assert.equal(issueFromFeedback(item(1)).title, '題1');
    assert.equal(issueFromFeedback(item(1, { game: 'hanabi' }), { gameName: '花火' }).title, '[花火] 題1');
});

test('本文に、種別・ゲーム・連絡先・受け付けの経路を付ける。AI のことは書かない', () => {
    const { body } = issueFromFeedback(item(1, { game: 'hanabi', kind: 'bug', contact: 'me@example.com' }), { gameName: '花火' });
    assert.match(body, /^```\n本文1\n```\n\n---\n/);
    assert.match(body, /- 種別: 不具合/);
    assert.match(body, /- ゲーム: 花火（hanabi）/);
    assert.match(body, /- 連絡先: me@example\.com/);
    assert.match(body, /GitHub のアカウントなし/);
    assert.doesNotMatch(body + issueFromFeedback(item(1)).title, /claude|anthropic|\bAI\b|生成/i);
    assert.match(issueFromFeedback(item(1, { body: '' })).body, /^（本文なし）\n/);
    // 参照・リンクは、本文の中のバッククォートより長い囲みに入れて無効にする
    const quoted = issueFromFeedback(item(1, { body: 'see other/repo#1 ````x````' })).body;
    assert.match(quoted, /^`````\nsee other\/repo#1 ````x````\n`````\n/);
});

test('製作者以外のフォーム由来の Issue には user-feedback ラベルを付ける', () => {
    assert.deepEqual(issueFromFeedback(item(1, { kind: 'other' })).labels, ['user-feedback']);
    assert.equal(FEEDBACK_LABEL, 'user-feedback');
});

test('送信者名が製作者なら、ラベルを付けない（種別のラベルだけ）。それ以外は、user-feedback を付ける', () => {
    assert.equal(OWNER_NAME, 'かずき');
    for (const name of ['かずき', ' かずき ']) {
        const { labels, body } = issueFromFeedback(item(1, { name, kind: 'request' }));
        assert.deepEqual(labels, ['enhancement']);
        assert.doesNotMatch(body, /送信者/);
    }
    for (const name of [undefined, '', 'たろう', 'かずきち']) {
        const { labels, body } = issueFromFeedback(item(1, { name, kind: 'other' }));
        assert.deepEqual(labels, ['user-feedback']);
        assert.equal(/- 送信者: たろう/.test(body), name === 'たろう');
    }
    assert.match(issueFromFeedback(item(1, { name: '@bob' })).body, /- 送信者: @\u200Bbob/);
});

test('種別に応じて enhancement・bug のラベルも付ける。その他・不明は feedback だけ', () => {
    assert.deepEqual(issueFromFeedback(item(1, { kind: 'request' })).labels, ['user-feedback', 'enhancement']);
    assert.deepEqual(issueFromFeedback(item(1, { kind: 'bug' })).labels, ['user-feedback', 'bug']);
    assert.deepEqual(issueFromFeedback(item(1, { kind: 'other' })).labels, ['user-feedback']);
    assert.deepEqual(issueFromFeedback(item(1, { kind: undefined })).labels, ['user-feedback']);
});

test('ensureLabel：enhancement・bug は GitHub の標準の色・説明で作る', async () => {
    const bodies = [];
    for (const name of ['user-feedback', 'enhancement', 'bug']) await ensureLabel({ token: 't', repository: 'o/r', name, log: () => {}, fetchImpl: async (url, init) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 201 }; } });
    assert.deepEqual(bodies.map((b) => [b.name, b.color]), [['user-feedback', 'fbca04'], ['enhancement', 'a2eeef'], ['bug', 'd73a4a']]);
});

test('syncFeedback は、createIssue にラベルを渡す', async () => {
    const seen = [];
    await syncFeedback({ store: new FakeStore([item(1)]), createIssue: async (issue) => { seen.push(issue); return 1; }, log: () => {} });
    assert.deepEqual(seen[0].labels, ['user-feedback', 'enhancement']);
});

test('ensureLabel：作れたら true、既にあれば（422）false で黙って進む、通信の失敗でも投げない', async () => {
    const calls = [];
    const ok = await ensureLabel({ token: 't', repository: 'o/r', log: () => {}, fetchImpl: async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 201 }; } });
    assert.equal(ok, true);
    assert.equal(calls[0].url, 'https://api.github.com/repos/o/r/labels');
    assert.equal(calls[0].body.name, 'user-feedback');
    const logs = [];
    assert.equal(await ensureLabel({ token: 't', repository: 'o/r', log: (m) => logs.push(m), fetchImpl: async () => ({ ok: false, status: 422 }) }), false);
    assert.equal(logs.length, 0);
    assert.equal(await ensureLabel({ token: 't', repository: 'o/r', log: (m) => logs.push(m), fetchImpl: async () => { throw new Error('net'); } }), false);
    assert.equal(logs.length, 1);
});

test('@名前 は通知が飛ばないように、見えない文字を挟む', () => {
    const { title, body } = issueFromFeedback(item(1, { title: '@octocat へ', body: 'cc @someone', contact: '@me' }));
    for (const text of [title, body]) assert.doesNotMatch(text, /@[A-Za-z]/);
    assert.match(body, /@​someone/);
});

test('古い順に Issue にして done にする。1件の失敗でほかを止めず、失敗した件は pending のまま', async () => {
    const store = new FakeStore([item(3), item(1), item(2)]);
    let number = 100;
    const titles = [];
    const result = await syncFeedback({
        store, log: () => {},
        createIssue: async ({ title }) => { titles.push(title); if (title.includes('題2')) throw new Error('boom'); return ++number; }
    });
    assert.deepEqual(titles.map((t) => t.slice(-2)), ['題1', '題2', '題3']);
    assert.deepEqual(result, { created: [101, 102], failed: [item(2).pk], remaining: 0 });
    assert.deepEqual(store.done, [[item(1).pk, 101], [item(3).pk, 102]]);
    // 次の回には、失敗した件だけが残る
    assert.deepEqual((await store.listPending()).map((i) => i.pk), [item(2).pk]);
});

test('1回に作るのは MAX_PER_RUN 件まで。残りは次の回', async () => {
    const store = new FakeStore(Array.from({ length: MAX_PER_RUN + 3 }, (_, i) => item(i + 1)));
    const result = await syncFeedback({ store, log: () => {}, createIssue: async () => 1 });
    assert.equal(result.created.length, MAX_PER_RUN);
    assert.equal(result.remaining, 3);
});

test('受け付けがなければ、何もしない', async () => {
    const result = await syncFeedback({ store: new FakeStore([]), createIssue: async () => assert.fail('作らない'), log: () => {} });
    assert.deepEqual(result, { created: [], failed: [], remaining: 0 });
});

test('ゲーム名は manifest の name。なければフォルダ名', () => {
    const dir = mkdtempSync(join(tmpdir(), 'web-games-names-'));
    try {
        mkdirSync(join(dir, 'hanabi', 'public'), { recursive: true });
        writeFileSync(join(dir, 'hanabi', 'public', 'manifest.webmanifest'), JSON.stringify({ name: '花火' }));
        assert.equal(gameNameOf('hanabi', dir), '花火');
        assert.equal(gameNameOf('nothing', dir), 'nothing');
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('AWS CLI の保存先：pending を scan して値にもどし、done の書き込みは番号と7日の期限を付ける', async () => {
    const calls = [];
    const store = new AwsCliFeedbackStore('table-x', (args) => {
        calls.push(args);
        return JSON.stringify({ Items: [{ pk: { S: 'FEEDBACK#1' }, title: { S: 't' }, createdAt: { N: '5' } }] });
    });
    assert.deepEqual(await store.listPending(), [{ pk: 'FEEDBACK#1', title: 't', createdAt: 5 }]);
    assert.deepEqual(calls[0].slice(0, 4), ['dynamodb', 'scan', '--table-name', 'table-x']);
    await store.markDone('FEEDBACK#1', 12, 1_000_000_000_000);
    const args = calls[1];
    assert.equal(args[1], 'update-item');
    assert.deepEqual(JSON.parse(args[args.indexOf('--key') + 1]), { pk: { S: 'FEEDBACK#1' } });
    const values = JSON.parse(args[args.indexOf('--expression-attribute-values') + 1]);
    assert.deepEqual(values, { ':d': { S: 'done' }, ':n': { N: '12' }, ':e': { N: String(1_000_000_000 + 7 * 24 * 60 * 60) } });
});

test('GitHub：Issue を作って番号を返す。失敗は理由つきで投げる', async () => {
    let seen;
    const create = githubCreateIssue({ token: 't0k', repository: 'o/r', fetchImpl: async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ number: 7 }) }; } });
    assert.equal(await create({ title: 'a', body: 'b' }), 7);
    assert.equal(seen.url, 'https://api.github.com/repos/o/r/issues');
    assert.equal(seen.init.headers.Authorization, 'Bearer t0k');
    assert.deepEqual(JSON.parse(seen.init.body), { title: 'a', body: 'b' });
    await create({ title: 'a', body: 'b', labels: ['feedback'] });
    assert.deepEqual(JSON.parse(seen.init.body), { title: 'a', body: 'b', labels: ['feedback'] });
    const failing = githubCreateIssue({ token: 'x', repository: 'o/r', fetchImpl: async () => ({ ok: false, status: 403, text: async () => 'rate' }) });
    await assert.rejects(failing({ title: 'a', body: 'b' }), /403/);
});
