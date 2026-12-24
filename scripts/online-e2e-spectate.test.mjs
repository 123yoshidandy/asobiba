// 観戦の通し試験の判定（scripts/online-e2e-spectate-rules.mjs）のテスト
// 使い方: node --test scripts/online-e2e-spectate.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canSpectate, leakedSecrets, secretsOf } from './online-e2e-spectate-rules.mjs';

const seat0 = { seat: 0, turn: 0, canAct: true, players: [{ name: 'あ', hand: ['s1', 'h2'], count: 2 }, { name: 'い', count: 2 }] };
const seat1 = { seat: 1, turn: 0, canAct: false, players: [{ name: 'あ', count: 2 }, { name: 'い', hand: ['d3', 'c4'], count: 2 }] };
const watcher = { seat: null, turn: 0, canAct: false, players: [{ name: 'あ', count: 2 }, { name: 'い', count: 2 }] };

test('観戦できるのは、定義に maxSpectators と spectatorView があるゲームだけ', () => {
    assert.equal(canSpectate({ maxSpectators: 4, spectatorView: () => ({}) }), true);
    assert.equal(canSpectate({ spectatorView: () => ({}) }), false);
    assert.equal(canSpectate({ maxSpectators: 4 }), false);
});

test('秘密は、その席のビューにだけある手札。公開の値・真偽値・単独の数は数えない', () => {
    assert.deepEqual(secretsOf([seat0, seat1]).map(({ seat, path }) => `${seat}:${path}`), ['0:players.0.hand', '1:players.1.hand']);
});

test('観戦のビューに他人の手札があれば、場所を返す', () => {
    assert.deepEqual(leakedSecrets(watcher, [seat0, seat1]), []);
    assert.deepEqual(leakedSecrets({ ...watcher, players: [seat0.players[0], watcher.players[1]] }, [seat0, seat1]), ['席0の players.0.hand']);
});

test('長い秘密の文字列は、別の場所や画面の HTML に出ても漏れにする', () => {
    const views = [{ mine: 'ABCDEFGHIJ' }, { mine: null }];
    assert.deepEqual(leakedSecrets({ mine: null }, views), []);
    assert.deepEqual(leakedSecrets({ log: ['ABCDEFGHIJ'] }, views), ['席0の mine']);
    assert.deepEqual(leakedSecrets({ mine: null }, views, '<p>ABCDEFGHIJ</p>'), ['席0の mine']);
});
