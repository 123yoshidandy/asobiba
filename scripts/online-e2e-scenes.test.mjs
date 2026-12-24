// 場面の通し試験（scripts/online-e2e-scenes.mjs）の部品のテスト（Chrome は起動しない）
// 使い方: node --test scripts/online-e2e-scenes.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { humanCount, leftOpen, parseArgs, planStart } from './online-e2e-scenes.mjs';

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

// 人数の設定で始められるかが決まるゲームの形
const counted = {
    minPlayers: 2,
    maxPlayers: 3,
    canStart: ({ players, settings }) => (players.length === Number(settings.count) ? null : '人数が違います'),
    settings: { defaults: () => ({ count: '2' }), validate: (patch, current) => ({ ...current, ...patch }) }
};

test('始め方：今の人数で始められれば、そのまま', () => {
    assert.deepEqual(planStart({ maxPlayers: 4 }, 3), { humans: 3, patch: null });
    assert.deepEqual(planStart(counted, 2), { humans: 2, patch: null });
});

test('始め方：人数の設定があれば、部屋の人数に合わせる', () => {
    assert.deepEqual(planStart(counted, 3), { humans: 3, patch: { count: '3' } });
});

test('始め方：合わせられなければ、2人にする', () => {
    const two = { canStart: ({ players }) => (players.length === 2 ? null : '2人です') };
    assert.deepEqual(planStart(two, 3), { humans: 2, patch: null });
    const refuses = { ...counted, settings: { ...counted.settings, validate: () => { throw new Error('使えません'); } } };
    assert.deepEqual(planStart(refuses, 3), { humans: 2, patch: null });
});

test('始め方：足りない人数は CPU で埋めて確かめる', () => {
    const four = { minPlayers: 4, canStart: ({ players }) => (players.length === 4 ? null : '4人です') };
    assert.deepEqual(planStart(four, 3), { humans: 3, patch: null });
});
