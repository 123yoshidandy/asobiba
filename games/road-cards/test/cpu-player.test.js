import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, chooseCpuCommand, suggest, SEARCH } from '../public/js/cpu-player.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: true }));

// 試し打ちの回数を減らして打つ
function light(run, rollouts = 100) {
    const full = SEARCH.rollouts;
    SEARCH.rollouts = rollouts;
    try {
        return run();
    } finally {
        SEARCH.rollouts = full;
    }
}

describe('つよい（試し打ち）', () => {
    it('全部の人数と目標の距離で、最後まで進む', () => {
        light(() => {
            for (const n of [2, 3, 4]) {
                for (const target of ['700', '1000']) {
                    const game = new Game(players(n), { seed: n, target });
                    for (let i = 0; i < 2000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], 'strong'), game.lastError).toBe(true);
                    expect(game.isOver()).toBe(true);
                }
            }
        }, 40);
    });

    it('ほかの人の手札と山札を入れ替えても、手が変わらない', () => {
        const a = new Game(players(3), { seed: 4 });
        const b = new Game(players(3), { seed: 4 });
        const seat = a.turn;
        const other = (seat + 1) % 3;
        [b.hands[other], b.deck] = [b.deck.slice(0, b.hands[other].length), [...b.hands[other], ...b.deck.slice(b.hands[other].length)].reverse()];
        light(() => expect(chooseCpuCommand(a, seat, 'strong')).toEqual(chooseCpuCommand(b, seat, 'strong')));
    });

    it('ヒントの決め方より多く勝つ（2人）', () => {
        let wins = 0;
        light(() => {
            for (let i = 0; i < 80; i++) {
                const game = new Game(players(2), { seed: 100 + Math.floor(i / 2) });
                const me = i % 2;
                while (!game.isOver()) {
                    const seat = game.actors()[0];
                    if (seat === me) runCpuStep(game, seat, 'strong');
                    else expect(game.applyCommand(seat, suggest(game, seat)), game.lastError).toBe(true);
                }
                if (game.winners.includes(me)) wins += 1 / game.winners.length;
            }
        }, 250);
        expect(wins).toBeGreaterThan(40);
    }, 30000);
});
