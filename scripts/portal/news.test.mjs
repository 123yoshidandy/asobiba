// 一覧の「新しいゲーム」のお知らせのテスト
// 使い方: node --test scripts/portal/news.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNews, newsText, NEWS_KEY } from './news.js';
import { memoryStorage } from './settings-model.js';

const g = (game, added) => ({ game, name: game, added });
const before = [g('a', '2026-12-01'), g('b', '2026-12-10'), g('x', null)];

test('初めて開いた人には出さず、次から後に足されたゲーム（同じ日を含む）を新しい順に出す', () => {
    const news = createNews({ storage: memoryStorage() });
    assert.deepEqual(news.check(before), []);
    assert.deepEqual(news.check(before), []);
    const after = [...before, g('c', '2026-12-10'), g('d', '2026-12-12')];
    assert.deepEqual(news.check(after).map((x) => x.game), ['d', 'c']);
    assert.deepEqual(news.check(after).map((x) => x.game), ['d', 'c'], '閉じるまでは出る');
    news.dismiss(after);
    assert.deepEqual(news.check(after), []);
    assert.deepEqual(news.check([...after, g('e', '2026-12-13')]).map((x) => x.game), ['e']);
});

test('保存が壊れていれば初めて扱い。保存が使えなければ出さず、例外にもしない', () => {
    const storage = memoryStorage();
    storage.setItem(NEWS_KEY, '{');
    assert.deepEqual(createNews({ storage }).check(before), []);
    assert.deepEqual(createNews({ storage: null }).check(before), []);
    const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    assert.deepEqual(createNews({ storage: broken }).check(before), []);
    assert.doesNotThrow(() => createNews({ storage: broken }).dismiss(before));
});

test('1行の文：3本まで名前を出し、残りは本数', () => {
    assert.equal(newsText(['ほしみち']), '新しいゲーム 1本：ほしみち');
    assert.equal(newsText(['あ', 'い', 'う', 'え', 'お']), '新しいゲーム 5本：あ・い・う ほか2本');
});
