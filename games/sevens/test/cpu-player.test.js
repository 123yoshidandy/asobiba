import { describe, it, expect } from 'vitest';
import { DECK, JOKER } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, decide, slotValue, cpuActors } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { makeGame, setup, playToEnd, SEVENS } from './helpers.js';

// levels[0] の強さの人が1位になった数（席を回して数える）
function firstPlaces(levels, games, options = {}) {
    let wins = 0;
    for (let i = 0; i < games; i++) {
        const shift = i % levels.length;
        const seated = levels.map((_, seat) => levels[(seat + shift) % levels.length]);
        const game = playToEnd(makeGame(100 + i, options, levels.length), seated);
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
        expect(firstPlaces(['normal', 'easy', 'easy', 'easy'], 80)).toBeGreaterThan(26);
    });

    it('つよいは、ふつう3人を相手に、公平（4分の1）よりはっきり多く1位になる', () => {
        expect(firstPlaces(['strong', 'normal', 'normal', 'normal'], 24)).toBeGreaterThan(9);
    });
});

describe('CPU の手', () => {
    it('どの強さでも、できる手だけを選び、最後まで止まらない', () => {
        for (const level of ['easy', 'normal', 'random']) {
            for (const options of [{}, { joker: true, tunnel: true }]) {
                for (let seed = 1; seed <= 5; seed++) {
                    const game = makeGame(seed, options, 3 + (seed % 2));
                    game.players.forEach(p => { p.isCPU = true; });
                    for (let i = 0; i < 2000 && !game.isOver(); i++) {
                        const seat = cpuActors(game)[0];
                        expect(game.applyCommand(seat, chooseCpuCommand(game, seat, PROFILES[level]))).toBe(true);
                    }
                    expect(game.isOver()).toBe(true);
                }
            }
        }
    });

    it('同じ局面なら、同じ手を選ぶ（ゲームの乱数を使わない）', () => {
        const game = makeGame(4, { joker: true });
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
        const others = game.players.filter(p => p.id !== seat);
        const swap = others[0].hand;
        others[0].hand = others[1].hand.slice(0, swap.length);
        others[1].hand = [...others[1].hand.slice(swap.length), ...swap].slice(0, others[1].hand.length);
        expect(decide(view, createRandom(1), PROFILES.strong)).toEqual(a);
    });

    it('先に自分の札が続く場所を、ほかの人の札しかない場所より高く見る', () => {
        const hand = ['6S', '5S', '4S', '8H'];
        expect(slotValue(SEVENS, hand, false, '6S')).toBeGreaterThan(slotValue(SEVENS, hand, false, '8H'));
        // 端の札は、いつ出しても損がない
        const table = [...SEVENS, '8C', '9C', 'TC', 'JC', 'QC'];
        expect(slotValue(table, ['KC'], false, 'KC')).toBe(1);
    });

    it('出せる札がなければパスする。ジョーカーしか出せなければジョーカーを出す', () => {
        // 手札にない札は、すべて場にある（6 が出ていないので、A と 2 は出せない）
        const game = makeGame(1, { joker: true });
        const tableWithout = (hands) => DECK.filter(card => !hands.flat().includes(card));
        let hands = [['AS', '2S'], ['6S'], ['6H'], ['6D']];
        setup(game, { table: tableWithout(hands), hands, turn: 0 });
        expect(chooseCpuCommand(game, 0, PROFILES.normal)).toEqual({ type: 'pass' });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'pass' });
        hands = [['AS', JOKER], ['6S'], ['6H'], ['6D']];
        setup(game, { table: tableWithout(hands), hands, turn: 0, passes: [3, 0, 0, 0] });
        expect(chooseCpuCommand(game, 0, PROFILES.normal).type).toBe('joker');
        expect(chooseCpuCommand(game, 0, PROFILES.strong).type).toBe('joker');
    });
});
