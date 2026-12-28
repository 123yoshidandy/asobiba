import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { TRAIN_SEARCH, PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, decide, moveValue, bestChain, cpuActors } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { MEXICAN } from '../public/js/game.js';
import { makeGame, setup, playToEnd } from './helpers.js';

// levels[0] の強さの人が1位になった数（席を回して数える）
function firstPlaces(levels, games) {
    let wins = 0;
    for (let i = 0; i < games; i++) {
        const shift = i % levels.length;
        const seated = levels.map((_, seat) => levels[(seat + shift) % levels.length]);
        const game = playToEnd(makeGame(100 + i, {}, levels.length), seated);
        const seat = (levels.length - shift) % levels.length; // levels[0] が座った席
        if (game.players[seat].rank === 1) wins++;
    }
    return wins;
}

describe('CPU の強さ', () => {
    it('画面で選ぶのは3段階', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
    });

    it('古い名前や知らない名前は、3段階に読み替える', () => {
        expect(normalizeLevel('easy')).toBe('easy');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('expert')).toBe('strong');
        expect(normalizeLevel('strong')).toBe('strong');
        expect(normalizeLevel('normal')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
        expect(normalizeLevel('なにか')).toBe('normal');
    });

    it('ふつうは、やさしい3人を相手に、公平（4分の1）よりはっきり多く1位になる', () => {
        expect(firstPlaces(['normal', 'easy', 'easy', 'easy'], 400)).toBeGreaterThan(120);
    });

    it('つよいは、ふつう3人を相手に、公平（4分の1）よりはっきり多く1位になる', () => {
        // 打ち進める読みは1局が重いので、局数は少なめ（172試合で 52%。公平は 25%）
        expect(firstPlaces(['strong', 'normal', 'normal', 'normal'], 40)).toBeGreaterThan(13);
    });
});

describe('CPU の手', () => {
    it('どの強さでも、できる手だけを選び、最後まで止まらない（2〜4人・複数局も）', () => {
        const { playouts, maxSamples } = TRAIN_SEARCH;
        Object.assign(TRAIN_SEARCH, { playouts: 100, maxSamples: 32 }); // 進み方の確かめなので、読みは浅くする
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            for (let seed = 1; seed <= 6; seed++) {
                const game = makeGame(seed, { rounds: seed % 3 === 0 ? 4 : 1 }, 2 + (seed % 3));
                game.players.forEach(p => { p.isCPU = true; });
                for (let i = 0; i < 6000 && !game.isOver(); i++) {
                    const seat = cpuActors(game)[0];
                    expect(game.applyCommand(seat, chooseCpuCommand(game, seat, PROFILES[level]))).toBe(true);
                }
                expect(game.isOver()).toBe(true);
            }
        }
        Object.assign(TRAIN_SEARCH, { playouts, maxSamples });
    });

    it('同じ局面なら、同じ手を選ぶ（ゲームの乱数を使わない）', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = makeGame(4);
            const seat = game.turn;
            const before = JSON.stringify(game.persist());
            const a = chooseCpuCommand(game, seat, PROFILES[level]);
            const b = chooseCpuCommand(game, seat, PROFILES[level]);
            expect(a).toEqual(b);
            expect(JSON.stringify(game.persist())).toBe(before);
        }
    });

    it('ビューだけで決める（ほかの人の手札・山札が違っても、同じ手になる）', () => {
        const game = makeGame(6);
        const seat = game.turn;
        const a = decide(createGameView(game, seat, { events: false }), createRandom(1), PROFILES.strong);
        const others = game.players.filter(p => p.id !== seat);
        [others[0].hand, others[1].hand] = [others[1].hand, others[0].hand];
        game.boneyard.reverse();
        expect(decide(createGameView(game, seat, { events: false }), createRandom(1), PROFILES.strong)).toEqual(a);
    });

    it('出し切れる手を、いちばん先に選ぶ', () => {
        const game = makeGame(1, {}, 2);
        setup(game, { trains: { 0: ['3-12'] }, hands: [['3-5', '5-5'.replace('5-5', '1-1')], ['0-1']], turn: 0 });
        game.players[0].hand = ['3-5'];
        for (const level of ['normal', 'strong']) {
            expect(chooseCpuCommand(game, 0, PROFILES[level])).toEqual({ type: 'play', tile: '3-5', train: 0 });
        }
        const view = createGameView(game, 0, { events: false });
        expect(moveValue({ hand: view.hand, trains: view.trains, players: view.players, you: 0 }, { tile: '3-5', train: 0 })).toBe(1000);
    });
});

describe('手の値打ち', () => {
    const ctxOf = (game, seat) => {
        const view = createGameView(game, seat, { events: false });
        return { hand: view.hand, trains: view.trains, players: view.players, you: seat };
    };

    it('目の大きい牌を先に手放す。自分の列に出すほうを好む', () => {
        const game = makeGame(1, {}, 2);
        setup(game, { hands: [['2-12', '9-12', '4-4'], ['1-1']], turn: 0 });
        const ctx = ctxOf(game, 0);
        expect(moveValue(ctx, { tile: '9-12', train: 0 })).toBeGreaterThan(moveValue(ctx, { tile: '2-12', train: 0 }));
        expect(moveValue(ctx, { tile: '9-12', train: 0 })).toBeGreaterThan(moveValue(ctx, { tile: '9-12', train: MEXICAN }));
    });

    it('ダブルは、続けて出せる牌があるときだけ得', () => {
        const game = makeGame(1, {}, 2);
        setup(game, { trains: { 0: ['5-12'] }, hands: [['5-5', '5-9', '1-2'], ['1-1']], turn: 0 });
        const withFollow = moveValue(ctxOf(game, 0), { tile: '5-5', train: 0 });
        game.players[0].hand = ['5-5', '1-2', '1-3'];
        const without = moveValue(ctxOf(game, 0), { tile: '5-5', train: 0 });
        expect(withFollow).toBeGreaterThan(without);
    });

    it('パスで分かった「持っていない目」を端に作って、相手を足止めする', () => {
        const game = makeGame(1, {}, 2);
        setup(game, { trains: { [MEXICAN]: ['4-12'] }, hands: [['4-6', '4-8', '1-1'], ['2-2', '3-3']], turn: 0 });
        game.players[1].missing = [6];
        const ctx = ctxOf(game, 0);
        expect(moveValue(ctx, { tile: '4-6', train: MEXICAN })).toBeGreaterThan(moveValue(ctx, { tile: '4-8', train: MEXICAN }) - 1.2);
        game.players[1].missing = [];
        const plain = moveValue(ctxOf(game, 0), { tile: '4-6', train: MEXICAN });
        expect(moveValue(ctx, { tile: '4-6', train: MEXICAN })).toBeGreaterThan(plain);
    });

    it('bestChain：端の目から続けて出せる、目の合計の最大', () => {
        expect(bestChain([], 5)).toBe(0);
        expect(bestChain(['5-7', '7-9', '2-3'], 5)).toBe(12 + 16);
        expect(bestChain(['5-7', '7-9', '2-3'], 3)).toBe(5);
        // 並べ方が2通りあるとき、合計の大きいほうを選ぶ
        expect(bestChain(['5-6', '6-9', '5-1'], 5)).toBe(11 + 15);
        // 続きのないダブルは、最後の1枚でなければ得を減らす
        expect(bestChain(['5-5', '1-2'], 5)).toBeLessThan(10);
        expect(bestChain(['5-5'], 5)).toBe(10);
    });
});
