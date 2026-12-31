import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staleNames } from './latest-shards.mjs';

test('組ごとにいちばん新しい回を残し、前の回のまとめは外す', () => {
    const names = ['x-check-1-1', 'x-check-2-1', 'x-check-3-1', 'x-check-3-2', 'x-check-4-1', 'x-check-results'];
    assert.deepEqual(staleNames(names, 'x-check'), ['x-check-results', 'x-check-3-1']);
});

test('回は数の大きさで比べる', () => {
    assert.deepEqual(staleNames(['x-10-9', 'x-10-10', 'x-1-2'], 'x'), ['x-10-9']);
});

test('名前の形が違うもの（1つだけ取ったときの中身）は残す', () => {
    assert.deepEqual(staleNames(['shard-1', 'results.json', 'x-abc-1', 'y-1-1'], 'x'), []);
});
