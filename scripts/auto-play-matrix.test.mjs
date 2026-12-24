// 総当たりモード（scripts/auto-play-matrix.mjs）のテスト
// 使い方: node --test scripts/auto-play-matrix.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matrixCases, matrixVariants, numbersIn, runMatrix } from './auto-play-matrix.mjs';
import { playOnce, seedOf } from './auto-play.mjs';

const settings = {
    defaults: () => ({ level: 'normal', wide: false }),
    validate: (patch, current) => ({ ...current, ...patch })
};

// 数を1ずつ足して終わる見本。wide の「やさしい」は終わらない
const sample = {
    minPlayers: 2, maxPlayers: 4, settings,
    create: ({ settings: chosen }) => ({ n: 0, stuck: chosen.wide && chosen.level === 'easy' }),
    view: (game) => ({ n: game.n }),
    isOver: (game) => !game.stuck && game.n >= 3,
    cpu: { step: (game) => { game.n++; }, progress: (game) => game.n }
};

test('組み合わせ：既定は最少と最多、替えた設定は1つずつ、それぞれ強さごと', () => {
    const labels = matrixCases(sample, [{ key: 'wide', value: true }, { key: 'level', value: 'easy' }]).map((c) => c.label);
    assert.equal(labels.length, 9);
    assert.ok(labels.includes('4人・強さ=strong'));
    assert.ok(labels.includes('2人・強さ=easy・wide=true'));
});

test('強さの設定がないゲームは、強さを分けない', () => {
    assert.deepEqual(matrixCases({ minPlayers: 2, maxPlayers: 2 }).map((c) => c.label), ['2人']);
});

test('決めた手数で終わらない組は、失敗にする', async (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    const results = await runMatrix({
        root: '.', games: ['sample'], playOnce, seedOf, loadDefinition: async () => ({ ...sample, maxPlayers: 2, settings: { ...settings, defaults: () => ({ level: 'normal', wide: true }) } }),
        args: { seed: 1, rounds: 1, seconds: 5, budget: 60, maxSteps: 50, case: null }
    });
    assert.deepEqual(results.filter((r) => r.status === 'fail').map((r) => r.case), ['2人・強さ=easy']);
    assert.equal(results.filter((r) => r.status === 'ok').length >= 2, true);
});

test('選べる値は、型を限らず validate が受け付けたもの', () => {
    const mixed = {
        defaults: () => ({ triple: false, count: 52 }),
        validate: (patch, current) => ({
            triple: [true, false, 'quad'].includes(patch.triple) ? patch.triple : current.triple,
            count: [24, 52, 54].includes(patch.count) ? patch.count : current.count
        })
    };
    assert.deepEqual(matrixVariants(mixed, { words: ['quad'], numbers: numbersIn(['const COUNTS = [24, 52, 54];']) }),
        [{ key: 'triple', value: true }, { key: 'triple', value: 'quad' }, { key: 'count', value: 24 }, { key: 'count', value: 54 }]);
});

test('替えた設定がその人数で始められなければ、始められる人数にする', () => {
    const strict = { ...sample, canStart: (lobby) => (lobby.settings.wide && lobby.players.length !== 3 ? '3人だけ' : null) };
    const cases = matrixCases(strict, [{ key: 'wide', value: true }]).filter((c) => c.variant);
    assert.deepEqual([...new Set(cases.map((c) => c.count))], [3]);
});
