import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viewReads, addedKeys, judge } from './view-keys-rules.mjs';

const keys = (source) => viewReads(source).map((read) => read.key);

test('画面が読む view の項目を拾う', () => {
    assert.deepEqual(keys('if (view.you === 0) a(this.view.turn);'), ['you', 'turn']);
    assert.deepEqual(keys("import x from './card-view.js'; // view.you\n/* view.seat */"), []);
});

test('古い版に備えた読み方・あるかの確かめ・書き込みは除く', () => {
    assert.deepEqual(keys('view.a ?? 1; view.b?.c; view.d || 0; view.e === undefined; view.f = 1; view.g(); view.dataset.x'), []);
});

test('自分の席の項目がなければ失敗、ほかは知らせ', () => {
    const { failures, notices } = judge(viewReads('view.you === 0 && view.extra'), new Set(['seat']));
    assert.deepEqual(failures.map((r) => r.key), ['you']);
    assert.deepEqual(notices.map((r) => r.key), ['extra']);
});

test('同じ行で両方を見ていて、片方があれば失敗にしない', () => {
    assert.deepEqual(judge(viewReads('[view.you, view.seat].includes(null)'), new Set(['you'])).failures, []);
    assert.deepEqual(judge(viewReads('view.you === undefined ? view.seat : view.you'), new Set(['you'])).failures, []);
});

test('画面の側でビューに足す項目', () => {
    assert.deepEqual(addedKeys('view.me = 1; const v = { ...view, current: c, isMyTurn };'), ['me', 'current', 'isMyTurn']);
});
