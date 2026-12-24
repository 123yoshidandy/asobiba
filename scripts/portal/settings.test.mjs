// 入口のページの設定（保存・既定・壊れた値・保存できない環境）のテスト
// 使い方: node --test scripts/portal/settings.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSettings, memoryStorage, normalizeSettings, DEFAULT_SETTINGS, SETTINGS_KEY, SOUND_DEFAULT_KEY, BGM_VOLUME_KEY, EFFECTS_VOLUME_KEY, SHELVES } from './settings-model.js';

const storageWith = (initial = {}) => {
    const storage = memoryStorage();
    for (const [key, value] of Object.entries(initial)) storage.setItem(key, value);
    return storage;
};

test('何も保存していなければ、すべての欄を出し、サウンドの初期値はオン', () => {
    assert.deepEqual(createSettings({ storage: storageWith() }).get(), DEFAULT_SETTINGS);
});

test('欄の id は build-site.mjs の section と同じ2つ', () => {
    assert.deepEqual(SHELVES.map((shelf) => shelf.id), ['resume', 'recent', 'frequent', 'similar']);
});

test('欄を1つだけ隠すと、ほかの欄は残る。JSON は version 付きで保存される', () => {
    const storage = storageWith();
    const settings = createSettings({ storage });
    const next = settings.set({ shelves: { frequent: false, similar: true } });
    assert.deepEqual(next.shelves, { resume: true, recent: true, frequent: false, similar: true });
    assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_KEY)), { version: 1, shelves: { resume: true, recent: true, frequent: false, similar: true }, rememberFilters: true, roomSound: false, roomNotify: false, cardInfo: true });
    assert.deepEqual(createSettings({ storage }).get().shelves, next.shelves);
});

test('サウンドの初期値は、エンジンが読む別のキーに書く（on / off）', () => {
    const storage = storageWith();
    const settings = createSettings({ storage });
    settings.set({ soundDefault: 'off' });
    assert.equal(storage.getItem(SOUND_DEFAULT_KEY), 'off');
    assert.equal(settings.get().soundDefault, 'off');
    settings.set({ soundDefault: 'on' });
    assert.equal(storage.getItem(SOUND_DEFAULT_KEY), 'on');
    // 知らない値は無視して、今の値のまま
    settings.set({ soundDefault: 'loud' });
    assert.equal(settings.get().soundDefault, 'on');
});

test('サウンドの初期値だけ変えても、欄の設定は消えない（逆も同じ）', () => {
    const settings = createSettings({ storage: storageWith() });
    settings.set({ shelves: { recent: false } });
    settings.set({ soundDefault: 'off' });
    assert.deepEqual(settings.get(), { shelves: { resume: true, recent: false, frequent: true, similar: true }, soundDefault: 'off', bgmVolume: 'medium', effectsVolume: 'medium', rememberFilters: true, roomSound: false, roomNotify: false, cardInfo: true });
    // 以前あった「遊んだことのないゲーム」の保存値は、無視される
    settings.set({ shelves: { unplayed: false } });
    assert.deepEqual(settings.get().shelves, { resume: true, recent: false, frequent: true, similar: true });
    assert.equal(settings.get().soundDefault, 'off');
});

test('壊れた JSON・形の違う値・知らないキーは、既定に戻して読む', () => {
    assert.deepEqual(createSettings({ storage: storageWith({ [SETTINGS_KEY]: '{oops' }) }).get(), DEFAULT_SETTINGS);
    assert.deepEqual(createSettings({ storage: storageWith({ [SETTINGS_KEY]: '[1,2]' }) }).get(), DEFAULT_SETTINGS);
    assert.deepEqual(normalizeSettings({ shelves: { recent: 'no', frequent: false, other: true }, soundDefault: 5 }), {
        shelves: { resume: true, recent: true, frequent: false, similar: true },
        soundDefault: 'on',
        bgmVolume: 'medium',
        effectsVolume: 'medium',
        rememberFilters: true,
        roomSound: false,
        roomNotify: false,
        cardInfo: true
    });
    assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
});

test('絞り込みの保存は既定でオン。切ると、ほかの設定は変わらず保存される', () => {
    const storage = storageWith();
    const settings = createSettings({ storage });
    assert.equal(settings.get().rememberFilters, true);
    settings.set({ rememberFilters: false });
    assert.equal(createSettings({ storage }).get().rememberFilters, false);
    settings.set({ shelves: { recent: false } });
    assert.equal(settings.get().rememberFilters, false);
    // 真偽でない値は既定に戻す
    assert.equal(normalizeSettings({ rememberFilters: 'no' }).rememberFilters, true);
});

test('localStorage が使えない（なし・読み書きで投げる）環境でも、投げずに既定で動く', () => {
    assert.deepEqual(createSettings({}).get(), DEFAULT_SETTINGS);
    const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
    const settings = createSettings({ storage: broken });
    assert.deepEqual(settings.get(), DEFAULT_SETTINGS);
    assert.doesNotThrow(() => settings.set({ shelves: { recent: false }, soundDefault: 'off' }));
});

test('変えたら、登録した画面に変えたあとの全体を知らせる。外すと知らせない', () => {
    const settings = createSettings({ storage: storageWith() });
    const seen = [];
    const off = settings.subscribe((value) => seen.push(value.soundDefault));
    settings.set({ soundDefault: 'off' });
    off();
    settings.set({ soundDefault: 'on' });
    assert.deepEqual(seen, ['off']);
});

// ===== 名前を変える（renameAccount） =====
test('BGM と効果音の大きさは、エンジンが読む別のキーに書く。知らない値は中', () => {
    const storage = storageWith({ [BGM_VOLUME_KEY]: 'huge' });
    const settings = createSettings({ storage });
    assert.equal(settings.get().bgmVolume, 'medium');
    settings.set({ bgmVolume: 'small' });
    settings.set({ effectsVolume: 'large' });
    assert.equal(storage.getItem(BGM_VOLUME_KEY), 'small');
    assert.equal(storage.getItem(EFFECTS_VOLUME_KEY), 'large');
    assert.equal(settings.get().bgmVolume, 'small');
});

import { renameAccount, renameErrorMessage, RENAME_MAX_CALLS } from './settings-model.js';

const reply = (status, json) => ({ ok: status >= 200 && status < 300, status, json: async () => json });
const rename = (responses, extra = {}) => {
    const calls = [];
    const queue = [...responses];
    const fetchImpl = async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body), method: init.method });
        const next = queue.length > 1 ? queue.shift() : queue[0];
        if (next instanceof Error) throw next;
        return next;
    };
    const options = { from: 'あお', to: 'みどり', url: 'https://x.test', fetchImpl, flush: async () => 0, pending: () => [], ...extra };
    return { calls, run: () => renameAccount(options) };
};

test('名前を変える：POST /rename に { from, to } を送り、成功したら新しい名前を返す', async () => {
    const { calls, run } = rename([reply(200, { ok: true, name: 'みどり', done: true, moved: true })]);
    assert.deepEqual(await run(), { ok: true, name: 'みどり', moved: true });
    assert.deepEqual(calls, [{ url: 'https://x.test/rename', method: 'POST', body: { from: 'あお', to: 'みどり' } }]);
});

test('名前を変える：done: false のあいだ呼び直し、true で終わる。記録がなければ moved: false', async () => {
    const { calls, run } = rename([reply(200, { done: false, name: 'みどり' }), reply(200, { done: false }), reply(200, { done: true, name: 'みどり', moved: false })]);
    assert.deepEqual(await run(), { ok: true, name: 'みどり', moved: false });
    assert.equal(calls.length, 3);
});

test('名前を変える：409・429・400・ネットワーク・5xx は、日本語の短い文で返す', async () => {
    assert.match((await rename([reply(409, { error: 'x' })]).run()).message, /もう記録があります/);
    assert.match((await rename([reply(429, {})]).run()).message, /上限/);
    assert.equal((await rename([reply(400, { error: '新しい名前が使えません' })]).run()).message, '新しい名前が使えません');
    assert.match((await rename([new Error('offline')]).run()).message, /つながってから/);
    assert.match((await rename([reply(500, {})]).run()).message, /つながってから/);
    assert.equal(renameErrorMessage(400), 'その名前は使えません');
});

test('名前を変える：途中で失敗したら、続きから進めることを伝える。回数の上限でも打ち切る', async () => {
    const halfway = await rename([reply(200, { done: false }), new Error('offline')]).run();
    assert.equal(halfway.ok, false);
    assert.match(halfway.message, /続きから/);
    const endless = rename([reply(200, { done: false })]);
    const result = await endless.run();
    assert.equal(result.ok, false);
    assert.equal(endless.calls.length, RENAME_MAX_CALLS);
});

test('名前を変える：送る前に未送信の結果を送り切る。残れば断り、サーバーは呼ばない', async () => {
    const order = [];
    const ok = rename([reply(200, { done: true })], { flush: async () => { order.push('flush'); } });
    await ok.run();
    assert.deepEqual(order, ['flush']);
    const stuck = rename([reply(200, { done: true })], { pending: () => [{ id: 'a' }] });
    assert.match((await stuck.run()).message, /送れていない結果/);
    assert.equal(stuck.calls.length, 0);
});

test('名前を変える：空・同じ名前・サーバーなしは、呼ぶ前に断る', async () => {
    for (const extra of [{ to: '' }, { to: 'あお' }, { url: null }]) {
        const attempt = rename([reply(200, { done: true })], extra);
        assert.equal((await attempt.run()).ok, false);
        assert.equal(attempt.calls.length, 0);
    }
});
