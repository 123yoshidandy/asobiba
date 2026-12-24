// 画面の検査の任意の指定の判定（scripts/layout-check-stress-rules.mjs）のテスト。ブラウザは使わない
// 使い方: node --test scripts/layout-check-stress.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from './layout-check-rules.mjs';
import { newProblems, boardProblems, rankGames, formatStress } from './layout-check-stress-rules.mjs';

const p = (key, weight = 1) => ({ key, weight, text: key });
const viewport = { width: 390, height: 664 };

test('任意の指定は、書いたときだけ入る', () => {
    assert.equal('turn' in parseArgs([]), false);
    assert.equal(parseArgs(['--turn']).turn, true);
    assert.equal(parseArgs(['--text', '1.3']).text, 1.3);
    assert.equal(parseArgs(['--zoom', '1.5']).zoom, 1.5);
    assert.throws(() => parseArgs(['--text', '1']));
    assert.throws(() => parseArgs(['--zoom', 'big']));
});

test('元より増えた問題だけを出す', () => {
    assert.deepEqual(newProblems([p('a'), p('a'), p('b')], [p('a')]).map((x) => x.key), ['a', 'b']);
    assert.deepEqual(newProblems([p('a')], [p('a')]), []);
});

test('盤：消える・戻すと大きさが違う', () => {
    const board = { width: 360, height: 360, cut: false };
    assert.equal(boardProblems(board, null, viewport)[0].weight, 3);
    assert.equal(boardProblems(board, { width: 0, height: 0 }, viewport, { back: true })[0].weight, 3);
    assert.equal(boardProblems(board, { width: 200, height: 200 }, viewport, { back: true }).length, 1);
    assert.deepEqual(boardProblems(board, { ...board }, viewport, { back: true }), []);
    assert.deepEqual(boardProblems(null, null, viewport), []);
});

test('結果の表：重い順に、ゲームごとに1行', () => {
    const results = [
        { game: 'light', variant: 'v', scenes: [{ scene: 's', problems: [p('x', 1)], shot: 'l.png' }] },
        { game: 'heavy', variant: 'v', scenes: [{ scene: 's', problems: [p('y', 1), p('z', 3)], shot: 'h.png' }] },
        { game: 'info', variant: 'v', scenes: [{ scene: 's', problems: [p('w', 0)], shot: 'i.png' }] },
        { game: 'fine', variant: 'v', scenes: [] }
    ];
    assert.deepEqual(rankGames(results).map((g) => g.game), ['heavy', 'light', 'info', 'fine']);
    const rows = formatStress(results).split('\n').filter((line) => /^\| [重中軽] \|/.test(line));
    assert.equal(rows.length, 2);
    assert.match(rows[0], /heavy/);
});
