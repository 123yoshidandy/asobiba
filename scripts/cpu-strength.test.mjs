import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paramsOf, modeOf, factionPlayer, lineupOf, skipReason, readResult, wilson, judge, parseArgs, formatMarkdown } from './cpu-strength.mjs';

test('runMatches の引数の名前を読む', () => {
    const params = paramsOf('function runMatches({ games, profiles, options = { a: 1, b: [2, 3] }, seedBase = 1 }) { return {}; }');
    assert.deepEqual(params, ['games', 'profiles', 'options', 'seedBase']);
    assert.equal(modeOf(params), 'seats');
    assert.equal(modeOf(['games', 'a', 'b']), 'ab');
    assert.equal(modeOf(['games', 'count', 'level']), null);
});

test('開始番号を受け取らない runMatches は、測らない', () => {
    assert.equal(skipReason(['games', 'a', 'b', 'seedBase']), null);
    assert.match(skipReason(['games', 'a', 'b', 'budgetMs']), /開始番号/);
    assert.match(skipReason(['games', 'count', 'level', 'seedBase']), /強さを席ごとに/);
});

test('座り方と、結果の読み取り', () => {
    assert.deepEqual(lineupOf(3, 's', 'n'), ['s', 'n', 'n']);
    assert.deepEqual(lineupOf(4, 's', 'n'), ['s', 'n', 's', 'n']);
    assert.deepEqual(readResult({ winsA: 6, winsB: 2, draws: 2, finished: 10 }, { mode: 'ab', played: 10 }), { win: 7, total: 10, games: 10 });
    assert.deepEqual(readResult({ wins: [3, 1, 2, 2], stuck: 1 }, { mode: 'seats', lineup: ['s', 'n', 's', 'n'], a: 's', played: 9 }), { win: 5, total: 8, games: 8 });
    assert.equal(readResult({ wins: 3 }, { mode: 'seats', lineup: ['s', 'n'], a: 's', played: 2 }), null);
});

test('幅と判定', () => {
    const [low, high] = wilson(0.5, 100);
    assert.ok(low > 0.39 && low < 0.42 && high > 0.58 && high < 0.61);
    assert.equal(judge({ share: 0.9, expected: 0.5, games: 30, a: 'strong' }).status, 'short');
    assert.deepEqual(['reversed', true], Object.values((({ status, sure }) => ({ status, sure }))(judge({ share: 0.2, expected: 0.5, games: 100, a: 'strong' }))));
    assert.equal(judge({ share: 0.53, expected: 0.5, games: 100, a: 'strong' }).status, 'small');
    assert.equal(judge({ share: 0.57, expected: 0.5, games: 100, a: 'strong' }).status, 'ok');
    assert.equal(judge({ share: 0.57, expected: 0.5, games: 100, a: 'normal' }).status, 'small');
});

test('引数と表', () => {
    assert.deepEqual(parseArgs(['go', '--shard', '2/8', '--seconds', '10']).shard, { index: 2, total: 8 });
    assert.throws(() => parseArgs(['--x']));
    const row = (game, status, share) => ({ game, a: 'strong', b: 'normal', status, share, expected: 0.5, games: 100, low: 0.1, high: 0.9, seconds: 1 });
    const text = formatMarkdown([row('aa', 'ok', 0.7), row('bb', 'reversed', 0.3), { game: 'cc', status: 'skip', reason: 'cpu-match がない' }]);
    assert.ok(text.indexOf('| bb |') < text.indexOf('| aa |'));
    assert.match(text, /cpu-match がない（1本）：cc/);
});

test('陣営で対戦するゲームは、強い方の陣営を入れ替えて打ち、勝ち数を陣営から読む', async () => {
    assert.equal(modeOf(['games', 'factions', 'seedBase', 'levels']), 'factions');
    const seen = [];
    const runMatches = ({ factions, levels, seedBase }) => {
        seen.push(`${seedBase}:${factions.map((f) => levels[f]).join(',')}`);
        return { finished: 1, wins: Object.fromEntries(factions.map((f) => [f, levels[f] === 'strong' ? 1 : 0])) };
    };
    const player = factionPlayer(runMatches, 'strong', 'normal');
    assert.equal(player.expected, 0.5);
    assert.deepEqual(await player.play(2), { win: 2, total: 2, games: 2 });
    assert.deepEqual(seen, ['2:strong,normal', '2:normal,strong']);
});
