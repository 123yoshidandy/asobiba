// 自動対局（scripts/auto-play.mjs）のテスト
// 使い方: node --test scripts/auto-play.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, playOnce, randomSettings, seedOf, startableCount } from './auto-play.mjs';

test('引数：種は省くと日付になる', () => {
    assert.equal(parseArgs([], new Date('2026-12-25T03:00:00Z')).seed, 20261225);
    const args = parseArgs(['azul', '--seed', '7', '--games', '2', '--shard', '2/3']);
    assert.deepEqual([args.games, args.seed, args.rounds, args.shard], [['azul'], 7, 2, { index: 2, total: 3 }]);
    assert.throws(() => parseArgs(['--shard', '4/3']));
});

test('種は、ゲーム・日・局ごとに違い、同じなら同じ', () => {
    assert.equal(seedOf('azul', 1, 1), seedOf('azul', 1, 1));
    assert.equal(new Set([seedOf('azul', 1, 1), seedOf('azul', 1, 2), seedOf('azul', 2, 1), seedOf('hex', 1, 1)]).size, 4);
});

test('設定：選べない組み合わせは元のままにする', () => {
    const settings = {
        defaults: () => ({ a: false, b: 'off', size: '9' }),
        validate: (patch, current) => { if (patch.b === 'on') throw new Error('選べない'); return { ...current, ...patch }; }
    };
    assert.deepEqual(randomSettings({ settings }, () => 0), { a: true, b: 'off', size: '9' });
});

// 数を1ずつ足して、goal で終わる見本のゲーム
const sample = (extra = {}, goal = 5) => ({
    minPlayers: 2, maxPlayers: 2,
    create: () => ({ n: 0 }),
    persist: (game) => ({ n: game.n }),
    restore: (saved) => ({ ...saved }),
    view: (game, seat) => ({ seat, n: game.n }),
    isOver: (game) => game.n >= goal,
    cpu: { needsStep: () => true, step: (game) => { game.n++; }, progress: (game) => game.n },
    ...extra
});

test('人数：始められない人数なら、始められる人数に替える', () => {
    const quads = sample({ maxPlayers: 4, canStart: ({ players }) => ([2, 4].includes(players.length) ? null : '2人か4人') });
    assert.deepEqual([2, 3, 4].map((n) => startableCount(quads, n, {})), [2, 2, 4]);
    const byBoard = sample({ maxPlayers: 4, maxPlayersFor: (settings) => (settings.xl ? 4 : 2) });
    assert.deepEqual([startableCount(byBoard, 4, {}), startableCount(byBoard, 4, { xl: true })], [2, 4]);
    assert.equal(startableCount(sample({ maxPlayers: 4 }), 3, undefined), 3);
});

test('終わりまで進む対局は成功。止まる・例外・保存のずれは失敗にする', () => {
    const run = (definition) => playOnce(definition, { seed: 1, seconds: 5 });
    assert.equal(run(sample()).status, 'ok');
    assert.equal(run(sample({ cpu: { step: () => false } })).status, 'fail');
    assert.match(run(sample({ cpu: { step: () => { throw new Error('だめ'); } } })).reason, /だめ/);
    assert.match(run(sample({ restore: () => ({ n: -1 }) })).reason, /保存から戻す/);
    assert.equal(run(sample({ cpu: undefined })).status, 'skip');
});

test('時計で進むゲームは、期限まで時刻を進める。期限のないゲームと、期限が進まないゲームは失敗にする', () => {
    const idle = { needsStep: () => false, step: () => false };
    const run = (extra) => playOnce(sample({ cpu: idle, ...extra }), { seed: 1, seconds: 5 });
    assert.equal(run({}).status, 'fail');
    assert.equal(run({ deadline: () => 2_000_000, onDeadline: (ctx) => { ctx.game.n = ctx.now() >= 2_000_000 ? 5 : 0; } }).status, 'ok');
    assert.equal(run({ deadline: () => 2_000_000, onDeadline: () => {} }).status, 'fail');
});
