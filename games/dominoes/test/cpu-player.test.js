import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, decide, moveValue, cpuActors } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { TILES } from '../public/js/game.js';
import { makeGame, setup, playToEnd, line } from './helpers.js';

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
        expect(firstPlaces(['normal', 'easy', 'easy', 'easy'], 600)).toBeGreaterThan(170);
    });

    it('つよいは、ふつう3人を相手に、公平（4分の1）よりはっきり多く1位になる', () => {
        expect(firstPlaces(['strong', 'normal', 'normal', 'normal'], 150)).toBeGreaterThan(44);
    });
});

describe('ふたりの対局', () => {
    it('つよいは、ふつうに勝ち越す（席を入れ替えて数える）', () => {
        expect(firstPlaces(['strong', 'normal'], 120)).toBeGreaterThan(62);
    });

    it('どの遊び方でも、つよいの手はできる手で、最後まで進む', () => {
        for (const options of [{}, { spinner: true }, { fives: true }]) {
            const game = playToEnd(makeGame(3, options, 2), ['strong', 'normal']);
            expect(game.isOver()).toBe(true);
        }
    });

    it('つよいは、相手の手札をのぞかない（違う手札でも、同じ手になる）', () => {
        const game = makeGame(7, {}, 2);
        for (let i = 0; i < 4; i++) game.applyCommand(game.turn, chooseCpuCommand(game, game.turn, PROFILES.normal));
        const seat = game.turn;
        const a = decide(createGameView(game, seat), createRandom(1), PROFILES.strong);
        // 相手の手札を、使っていない牌と入れ替える
        const used = new Set([...game.table.map(e => e.tile), ...game.players.flatMap(p => p.hand)]);
        const rival = game.players[1 - seat];
        rival.hand = TILES.filter(tile => !used.has(tile)).slice(0, rival.hand.length);
        expect(decide(createGameView(game, seat), createRandom(1), PROFILES.strong)).toEqual(a);
    });
});

describe('CPU の手', () => {
    it('どの強さでも、できる手だけを選び、最後まで止まらない（2〜4人）', () => {
        for (const level of ['easy', 'normal', 'random']) {
            for (let seed = 1; seed <= 12; seed++) {
                const game = makeGame(seed, {}, 2 + (seed % 3));
                game.players.forEach(p => { p.isCPU = true; });
                for (let i = 0; i < 200 && !game.isOver(); i++) {
                    const seat = cpuActors(game)[0];
                    expect(game.applyCommand(seat, chooseCpuCommand(game, seat, PROFILES[level]))).toBe(true);
                }
                expect(game.isOver()).toBe(true);
            }
        }
    });

    it('同じ局面なら、同じ手を選ぶ（ゲームの乱数を使わない）', () => {
        const game = makeGame(4);
        const seat = game.turn;
        const before = JSON.stringify(game.persist());
        const a = chooseCpuCommand(game, seat, PROFILES.strong);
        const b = chooseCpuCommand(game, seat, PROFILES.strong);
        expect(a).toEqual(b);
        expect(JSON.stringify(game.persist())).toBe(before);
    });

    it('ビューだけで決める（ほかの人の手札が違っても、同じ手になる）', () => {
        const game = makeGame(6);
        const seat = game.turn;
        const view = createGameView(game, seat, { events: false });
        const a = decide(view, createRandom(1), PROFILES.strong);
        // 席 seat 以外の2人の手札を入れ替えても、見えるのは枚数だけ
        const others = game.players.filter(p => p.id !== seat);
        [others[0].hand, others[1].hand] = [others[1].hand, others[0].hand];
        expect(decide(createGameView(game, seat, { events: false }), createRandom(1), PROFILES.strong)).toEqual(a);
    });

    it('出し切れる手を、いちばん先に選ぶ', () => {
        const game = makeGame(1);
        setup(game, { table: line([2, 4]), hands: [['45'], ['03'], ['13'], ['66']], turn: 0 });
        expect(chooseCpuCommand(game, 0, PROFILES.normal)).toEqual({ type: 'play', tile: '45', side: 'R' });
        expect(moveValue(game.table, ['45'], { tile: '45', side: 'R' }, game.players, 0)).toBe(1000);
    });

    it('目の大きい牌・ダブルを先に手放す。パスで分かった「持っていない目」を作れる端を高く見る', () => {
        const table = line([2, 4]);
        const players = [{ id: 0, count: 3, missing: [] }, { id: 1, count: 3, missing: [] }];
        // 両方とも右に出せる（4 の端）：04 より 46 のほうが重く、出したあとの端は 6 と 0
        const hand = ['04', '46', '12'];
        const light = moveValue(table, hand, { tile: '04', side: 'R' }, players, 0);
        const heavy = moveValue(table, hand, { tile: '46', side: 'R' }, players, 0);
        expect(heavy).not.toBe(light);
        // 相手の席1が 0 を持っていないと分かっていれば、端が 0 になる手が高い
        const blocked = [{ id: 0, count: 3, missing: [] }, { id: 1, count: 3, missing: [0] }];
        expect(moveValue(table, hand, { tile: '04', side: 'R' }, blocked, 0)).toBeGreaterThan(light);
    });
});
