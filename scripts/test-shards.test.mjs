// テストを並列の仕事に分ける（scripts/test-shards.mjs）のテスト
// 使い方: node --test scripts/test-shards.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planShards, SHARD_SECONDS, MAX_SHARDS, DEFAULT_WEIGHT } from './test-shards.mjs';

const REAL_WEIGHTS = JSON.parse(readFileSync(new URL('./test-weights.json', import.meta.url), 'utf8'));

const names = (count) => Array.from({ length: count }, (_, i) => `games/g${String(i).padStart(3, '0')}`);

test('0個なら何も流さない（空の matrix）', () => {
    assert.deepEqual(planShards(''), { has_targets: false, matrix: { include: [] } });
    assert.deepEqual(planShards('\n\n'), { has_targets: false, matrix: { include: [] } });
});

test(`少ないときは1つの仕事。重さの合計 ${SHARD_SECONDS} 秒ごとに1つ増え、最大 ${MAX_SHARDS}`, () => {
    // 重さを書かないものは DEFAULT_WEIGHT 秒として数える
    const perShard = Math.floor(SHARD_SECONDS / DEFAULT_WEIGHT);
    assert.equal(planShards(names(1).join('\n'), {}).matrix.include.length, 1);
    assert.equal(planShards(names(2).join('\n'), {}).matrix.include.length, 1);
    assert.equal(planShards(names(perShard).join('\n'), {}).matrix.include.length, 1);
    assert.equal(planShards(names(perShard + 1).join('\n'), {}).matrix.include.length, 2);
    assert.equal(planShards(names(1000).join('\n'), {}).matrix.include.length, MAX_SHARDS);
    // 数が少なくても、重いものがあれば分かれる（件数の上限は、ゲームの数）
    assert.equal(planShards('games/a\ngames/b', { 'games/a': 500, 'games/b': 500 }).matrix.include.length, 2);
});

test('全ゲーム（実測の表の全部＋重さのないもの）は MAX_SHARDS に分かれ、合計の最大/最小は 1.15 倍以内', () => {
    const list = [...Object.keys(REAL_WEIGHTS), ...names(90)].join('\n');
    const { matrix } = planShards(list);
    assert.equal(matrix.include.length, MAX_SHARDS);
    const loads = matrix.include.map(({ targets }) => targets.split(' ').reduce((sum, t) => sum + (REAL_WEIGHTS[t] ?? DEFAULT_WEIGHT), 0));
    assert.ok(Math.max(...loads) / Math.min(...loads) <= 1.15, `${loads}`);
});

test('全部が、ちょうど1回ずつ、どれかの仕事に入る。重さが同じなら、数のばらつきは1つ以内', () => {
    for (const count of [1, 7, 9, 31, 100, 183, 286]) {
        const { matrix } = planShards(names(count).join('\n'), {});
        const all = matrix.include.flatMap(({ targets }) => targets.split(' '));
        assert.deepEqual([...all].sort(), names(count));
        const sizes = matrix.include.map(({ targets }) => targets.split(' ').length);
        assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${count}: ${sizes}`);
    }
});

test('重さが同じなら、名前の順に1つずつ配る（隣り合う名前は別の仕事に入る）。重複と空行は無視', () => {
    const weights = Object.fromEntries(['a', 'b', 'c', 'd'].map((n) => [`games/${n}`, 100]));
    const { matrix } = planShards('games/b\ngames/a\n\ngames/b\ngames/c\ngames/d', weights);
    assert.deepEqual(matrix.include.map(({ shard }) => shard), ['1/2', '2/2']);
    assert.equal(matrix.include[0].targets, 'games/a games/c');
    assert.equal(matrix.include[1].targets, 'games/b games/d');
});

test('重いものは別の仕事に散らし、仕事ごとの合計の重さをそろえる', () => {
    const weights = { 'games/h1': 100, 'games/h2': 90, 'games/h3': 80 };
    const list = ['games/h1', 'games/h2', 'games/h3', ...names(120)].join('\n');
    const { matrix } = planShards(list, weights);
    assert.ok(matrix.include.length >= 3);
    const loads = matrix.include.map(({ targets }) => targets.split(' ').reduce((sum, t) => sum + (weights[t] ?? DEFAULT_WEIGHT), 0));
    assert.ok(Math.max(...loads) - Math.min(...loads) <= 100, `${loads}`);
    for (const h of ['games/h1', 'games/h2', 'games/h3']) {
        assert.equal(matrix.include.filter(({ targets }) => targets.split(' ').includes(h)).length, 1);
    }
    const heavy = matrix.include.map(({ targets }) => targets.split(' ').filter((t) => /games\/h[123]/.test(t)).length);
    assert.ok(Math.max(...heavy) <= 1, `重いものが1つの仕事に集まっている: ${heavy}`);
});
