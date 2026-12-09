// 入口のページの設定（保存・既定・壊れた値・保存できない環境）のテスト
// 使い方: node --test scripts/portal/settings.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSettings, memoryStorage, normalizeSettings, DEFAULT_SETTINGS, SETTINGS_KEY, SOUND_DEFAULT_KEY, SHELVES } from './settings-model.js';

const storageWith = (initial = {}) => {
    const storage = memoryStorage();
    for (const [key, value] of Object.entries(initial)) storage.setItem(key, value);
    return storage;
};

test('何も保存していなければ、すべての欄を出し、サウンドの初期値はオン', () => {
    assert.deepEqual(createSettings({ storage: storageWith() }).get(), DEFAULT_SETTINGS);
});

test('欄の id は build-site.mjs の section と同じ3つ', () => {
    assert.deepEqual(SHELVES.map((shelf) => shelf.id), ['recent', 'frequent', 'unplayed']);
});

test('欄を1つだけ隠すと、ほかの欄は残る。JSON は version 付きで保存される', () => {
    const storage = storageWith();
    const settings = createSettings({ storage });
    const next = settings.set({ shelves: { frequent: false } });
    assert.deepEqual(next.shelves, { recent: true, frequent: false, unplayed: true });
    assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_KEY)), { version: 1, shelves: { recent: true, frequent: false, unplayed: true } });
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
    assert.deepEqual(settings.get(), { shelves: { recent: false, frequent: true, unplayed: true }, soundDefault: 'off' });
    settings.set({ shelves: { unplayed: false } });
    assert.equal(settings.get().soundDefault, 'off');
});

test('壊れた JSON・形の違う値・知らないキーは、既定に戻して読む', () => {
    assert.deepEqual(createSettings({ storage: storageWith({ [SETTINGS_KEY]: '{oops' }) }).get(), DEFAULT_SETTINGS);
    assert.deepEqual(createSettings({ storage: storageWith({ [SETTINGS_KEY]: '[1,2]' }) }).get(), DEFAULT_SETTINGS);
    assert.deepEqual(normalizeSettings({ shelves: { recent: 'no', frequent: false, other: true }, soundDefault: 5 }), {
        shelves: { recent: true, frequent: false, unplayed: true },
        soundDefault: 'on'
    });
    assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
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
