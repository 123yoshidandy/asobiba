// テストを並列の仕事に分ける（scripts/test-shards.mjs）のテスト
// 使い方: node --test scripts/test-shards.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planShards, PER_SHARD, MAX_SHARDS } from './test-shards.mjs';

const names = (count) => Array.from({ length: count }, (_, i) => `games/g${String(i).padStart(3, '0')}`);

test('0個なら何も流さない（空の matrix）', () => {
    assert.deepEqual(planShards(''), { has_targets: false, matrix: { include: [] } });
    assert.deepEqual(planShards('\n\n'), { has_targets: false, matrix: { include: [] } });
});

test(`少ないときは1つの仕事。${PER_SHARD} 個ごとに1つ増え、最大 ${MAX_SHARDS}`, () => {
    assert.equal(planShards(names(1).join('\n')).matrix.include.length, 1);
    assert.equal(planShards(names(PER_SHARD).join('\n')).matrix.include.length, 1);
    assert.equal(planShards(names(PER_SHARD + 1).join('\n')).matrix.include.length, 2);
    assert.equal(planShards(names(100).join('\n')).matrix.include.length, MAX_SHARDS);
    assert.equal(planShards(names(183).join('\n')).matrix.include.length, MAX_SHARDS);
});

test('全部が、ちょうど1回ずつ、どれかの仕事に入る。数のばらつきは1つ以内', () => {
    for (const count of [1, 7, 9, 31, 100, 183]) {
        const { matrix } = planShards(names(count).join('\n'));
        const all = matrix.include.flatMap(({ targets }) => targets.split(' '));
        assert.deepEqual([...all].sort(), names(count));
        const sizes = matrix.include.map(({ targets }) => targets.split(' ').length);
        assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${count}: ${sizes}`);
    }
});

test('名前の順に1つずつ配る（隣り合う名前は別の仕事に入る）。重複と空行は無視', () => {
    const { matrix } = planShards('games/b\ngames/a\n\ngames/b\ngames/c\ngames/d\ngames/e\ngames/f\ngames/g\ngames/h\ngames/i\ngames/j');
    assert.deepEqual(matrix.include.map(({ shard }) => shard), ['1/2', '2/2']);
    assert.equal(matrix.include[0].targets, 'games/a games/c games/e games/g games/i');
    assert.equal(matrix.include[1].targets, 'games/b games/d games/f games/h games/j');
});
