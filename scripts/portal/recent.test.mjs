// 入口のページの「最近遊んだゲーム」（端末の記録・待ち行列との合わせ方）のテスト
// 使い方: node --test scripts/portal/recent.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRecent, mergeRecent, recentShelf, frequentShelf, RECENT_KEY, KEEP, resumeShelf, similarShelf, hasProgress } from './recent.js';

const memoryStorage = (initial = {}) => {
    const data = new Map(Object.entries(initial));
    return {
        data,
        getItem: (key) => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => data.set(key, String(value)),
        removeItem: (key) => data.delete(key)
    };
};

test('開いた印は新しい順に並び、同じゲームは1つにまとめて新しいほうを残す', () => {
    let time = 100;
    const recent = createRecent({ storage: memoryStorage(), now: () => time });
    assert.deepEqual(recent.list(), [], '何もなければ空（欄ごと隠す）');
    recent.touch('azul');
    time = 200;
    recent.touch('chess');
    time = 300;
    recent.touch('azul');
    assert.deepEqual(recent.list(), [{ game: 'azul', at: 300 }, { game: 'chess', at: 200 }]);
});

test('残す数を超えたら古いものから捨てる', () => {
    let time = 0;
    const recent = createRecent({ storage: memoryStorage(), now: () => ++time });
    for (let i = 0; i < KEEP + 5; i++) recent.touch(`g${i}`);
    const list = recent.list();
    assert.equal(list.length, KEEP);
    assert.equal(list[0].game, `g${KEEP + 4}`);
    assert.equal(list.at(-1).game, 'g5');
});

test('送れていない結果の時刻も足し、同じゲームは新しいほうを使う', () => {
    const recent = createRecent({ storage: memoryStorage({ [RECENT_KEY]: JSON.stringify([{ game: 'azul', at: 100 }, { game: 'chess', at: 50 }]) }), now: () => 0 });
    assert.deepEqual(
        recent.list([{ game: 'chess', at: 400 }, { game: 'go', at: 200 }]).map((e) => e.game),
        ['chess', 'go', 'azul']
    );
});

test('壊れた保存・形の違う値・保存できない端末でも落ちず、空として扱う', () => {
    const broken = createRecent({ storage: memoryStorage({ [RECENT_KEY]: '{not json' }) });
    assert.deepEqual(broken.list(), []);
    const odd = createRecent({ storage: memoryStorage({ [RECENT_KEY]: JSON.stringify([null, { game: 3, at: 1 }, { game: 'a' }, { game: 'ok', at: 5 }]) }) });
    assert.deepEqual(odd.list(), [{ game: 'ok', at: 5 }]);
    const noStorage = createRecent({ storage: null });
    noStorage.touch('azul');
    assert.deepEqual(noStorage.list(), []);
    const throwing = createRecent({ storage: { getItem: () => null, setItem: () => { throw new Error('quota'); } } });
    assert.doesNotThrow(() => throwing.touch('azul'));
    assert.deepEqual(mergeRecent([{ game: 'x', at: NaN }]), []);
});

test('「最近遊んだゲーム」は時刻の分かるもの（端末・待ち行列・サーバー）だけを新しい順。回数では埋めない', () => {
    const timed = [
        { game: 'azul', at: 100 },          // 端末で開いた印
        { game: 'chess', at: 300 },         // 送れていない結果
        { game: 'azul', at: 500 },          // サーバーの lastPlayedAt（新しいほうを使う）
        { game: 'go', at: 200 }
    ];
    assert.deepEqual(recentShelf({ timed, plays: { hanabi: 9 } }), ['azul', 'chess', 'go']);
    assert.deepEqual(recentShelf(), []);
    assert.deepEqual(recentShelf({ timed: [{ game: 'x', at: NaN }] }), []);
});

test('「よく遊んでいるゲーム」は記録のあるゲームを回数の多い順、同じ回数なら一覧の読みの順', () => {
    const plays = { azul: 9, chess: 1, qwixx: 2, hanabi: 5, splendor: 2, zero: 0, bad: NaN };
    // 回数が同じ（qwixx・splendor）なら一覧の読みの順（order）。0 回・数でないものは出さない
    const order = ['splendor', 'qwixx', 'go', 'azul', 'chess', 'hanabi'];
    assert.deepEqual(frequentShelf({ plays, order }), ['azul', 'hanabi', 'splendor', 'qwixx', 'chess']);
    assert.deepEqual(frequentShelf({ plays: { b: 1, a: 1, c: 1 }, order: ['c'] }), ['c', 'a', 'b'], 'order にないものは後ろに名前の順');
    assert.deepEqual(frequentShelf(), [], '名前・記録がなければ空（欄は隠れる）');
    assert.deepEqual(frequentShelf({ plays: null }), []);
});

test('続きから：途中の対局が残っているゲームだけを、最近遊んだ順に出す', () => {
    const entries = Object.entries({
        'azul.save': '{"players":[]}',
        'kingoftokyo.save.v1': '{"a":1}',
        'burgundy.save': '{"a":1}',
        'hex.save': 'null',
        'go.save': '壊れている',
        'azul.speed': '{"a":1}',
        'unknown.save': '{"a":1}'
    });
    const storage = { length: entries.length, key: (i) => entries[i][0], getItem: (key) => Object.fromEntries(entries)[key] ?? null };
    const order = ['azul', 'castles-of-burgundy', 'go', 'hex', 'king-of-tokyo'];
    assert.deepEqual(resumeShelf({ storage, order }), ['azul', 'castles-of-burgundy', 'king-of-tokyo']);
    assert.deepEqual(resumeShelf({ storage, order, timed: [{ game: 'king-of-tokyo', at: 5 }, { game: 'hex', at: 9 }] }), ['king-of-tokyo', 'azul', 'castles-of-burgundy']);
    assert.deepEqual(resumeShelf({ storage: null, order }), []);
});

test('〜が好きなら：ジャンルの近いゲームを、人数・難しさ・時間の近い順に出す。遊んだものと、ジャンルの重ならないものは出さない', () => {
    const game = (name, genres, players, weight, minutes) => ({ game: name, genres, players, weight, minutes });
    const games = [
        game('chess', ['盤'], [1, 2], 4, [20, 40]),
        game('shogi', ['盤'], [1, 2], 4, [20, 40]),
        game('party', ['盤'], [4, 5, 6], 1, [5, 5]),
        game('poker', ['カード'], [2, 3], 4, [20, 40]),
        game('go', ['盤'], [1, 2], 5, [20, 40]),
        game('unknown', ['盤'], [1, 2], null, null)
    ];
    assert.deepEqual(similarShelf({ base: 'chess', games }), ['shogi', 'go', 'unknown', 'party']);
    assert.deepEqual(similarShelf({ base: 'chess', games, played: new Set(['shogi']) }), ['go', 'unknown', 'party']);
    assert.deepEqual(similarShelf({ base: 'none', games }), []);
    assert.deepEqual(similarShelf(), []);
});

test('途中のゲーム：人が1手も動かしていない保存・空の保存は数えない', () => {
    const players = [{ isCPU: false }, { isCPU: true }];
    assert.equal(hasProgress({ players, commands: [] }), false);
    assert.equal(hasProgress({ players, commands: [{ playerId: 1 }] }), false);
    assert.equal(hasProgress({ players, commands: [{ playerId: 1 }, { seat: 0 }] }), true);
    assert.equal(hasProgress({ seed: 1, commands: [] }), false);
    assert.equal(hasProgress({ seed: 1, commands: [], hole: 2 }), true);
    assert.equal(hasProgress({ seed: 1, commands: [{}, null] }), true);
    assert.equal(hasProgress({ log: [] }), false);
    assert.equal(hasProgress({ log: [1] }), true);
    assert.equal(hasProgress({}), false);
    assert.equal(hasProgress([]), false);
    assert.equal(hasProgress(null), false);
});

test('途中のゲーム：保存の頭がゲームの名前と違う pokemon-ierukana（ierukana.）も出る', () => {
    const storage = memoryStorage({ 'ierukana.save': '{"mode":"gen","commands":[{"name":"a"}]}' });
    storage.key = (i) => [...storage.data.keys()][i];
    Object.defineProperty(storage, 'length', { get: () => storage.data.size });
    assert.deepEqual(resumeShelf({ storage, order: ['pokemon-ierukana'] }), ['pokemon-ierukana']);
});
