// 押す場所の大きさと文字の濃さの差の集計（scripts/layout-measure.mjs）のテスト
// 使い方: node --test scripts/layout-measure.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrast, measureRows, measureTable } from './layout-measure.mjs';

test('濃さの差：白と黒は 21、同じ色は 1。順番は問わない', () => {
    assert.equal(Math.round(contrast([0, 0, 0], [255, 255, 255])), 21);
    assert.equal(contrast([90, 90, 90], [90, 90, 90]), 1);
    assert.equal(contrast([10, 200, 30], [0, 0, 0]), contrast([0, 0, 0], [10, 200, 30]));
});

test('同じ要素は、いちばん悪い1つにまとめ、悪い順に並べる。測っていない結果は飛ばす', () => {
    const text = (label, grey) => ({ label, text: 'あ|い', size: 12, color: [grey, grey, grey], back: [0, 0, 0], approx: false });
    const results = [
        { game: 'a', measures: {
            title: { taps: [{ label: 'button.x', width: 30, height: 40 }, { label: 'button.big', width: 60, height: 44 }], texts: [text('p.sub', 60), text('p.ok', 255)] },
            play: { taps: [{ label: 'button.x', width: 20, height: 40 }], texts: [text('p.sub', 40)] }
        } },
        { game: 'b' }
    ];
    const { taps, texts } = measureRows(results);
    assert.deepEqual(taps, [{ game: 'a', phase: 'play', label: 'button.x', width: 20, height: 40 }]);
    assert.deepEqual(texts.map((r) => [r.label, r.phase]), [['p.sub', 'play']]);
    assert.match(measureTable(results), /あ\\\|い/);
});
