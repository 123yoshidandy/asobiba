// 入口のページの「最近遊んだゲーム」（端末の記録・待ち行列との合わせ方）のテスト
// 使い方: node --test scripts/portal/recent.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRecent, mergeRecent, recentShelf, RECENT_KEY, KEEP } from './recent.js';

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

test('欄の並び：時刻の分かるもの（端末・待ち行列・サーバー）を新しい順、その後ろを回数の多い順で埋める', () => {
    const timed = [
        { game: 'azul', at: 100 },          // 端末で開いた印
        { game: 'chess', at: 300 },         // 送れていない結果
        { game: 'azul', at: 500 },          // サーバーの lastPlayedAt（新しいほうを使う）
        { game: 'go', at: 200 }
    ];
    const plays = { azul: 9, chess: 1, qwixx: 2, hanabi: 5, splendor: 2, zero: 0 };
    // 回数が同じ（qwixx・splendor）なら一覧の読みの順（order）。0 回は出さない。order にないものは後ろ
    const order = ['splendor', 'qwixx', 'go', 'azul', 'chess'];
    assert.deepEqual(recentShelf({ timed, plays, order }), ['azul', 'chess', 'go', 'hanabi', 'splendor', 'qwixx']);
    assert.deepEqual(recentShelf({ plays: { b: 1, a: 1 } }), ['a', 'b'], 'order になければ名前の順');
    assert.deepEqual(recentShelf(), []);
    assert.deepEqual(recentShelf({ timed: [{ game: 'x', at: 1 }], plays: null }), ['x']);
});
