// 場面の通し試験（scripts/online-e2e-scenes.mjs）の部品のテスト（Chrome は起動しない）
// 使い方: node --test scripts/online-e2e-scenes.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { humanCount, leftOpen, parseArgs } from './online-e2e-scenes.mjs';

test('引数：ゲーム・人数・2局目を飛ばすか・画面の置き場所', () => {
    assert.deepEqual(parseArgs(['azul']), { game: 'azul', players: 3, rematch: true, shots: null });
    assert.deepEqual(parseArgs(['--players', '2', 'hex', '--skip-rematch', '--shots', '/x']), { game: 'hex', players: 2, rematch: false, shots: '/x' });
});

test('画面を開く人数は、2人以上でゲームの上限まで', () => {
    assert.equal(humanCount(3, 2), 2);
    assert.equal(humanCount(3, 4), 3);
    assert.equal(humanCount(1, 4), 2);
    assert.equal(humanCount(9, 6), 3);
});

test('2局目に残った窓は、1局目の初めにもあった窓を除いて数える', () => {
    assert.deepEqual(leftOpen(['hint'], ['hint', 'result']), ['result']);
    assert.deepEqual(leftOpen([], []), []);
});
