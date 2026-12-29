import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, chooseCommand, normalizeLevel, PROFILES } from '../public/js/cpu-player.js';
import { createRandom, shuffle } from '../public/js/random.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, isCPU: true }));

// strong の席の勝ち数（席を入れ替える）
function duel(a, b, games) {
    let wins = 0;
    for (let i = 0; i < games; i++) {
        const seatA = i % 2;
        const game = new Game(players(2), { seed: 100 + Math.floor(i / 2), rounds: 4 });
        while (!game.isOver()) runCpuStep(game, game.actor(), PROFILES[game.actor() === seatA ? a : b]);
        if (game.winners.includes(seatA)) wins++;
    }
    return wins;
}

describe('CPU', () => {
    it('古い名前や知らない値は、ふつうにする', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('?')).toBe('normal');
    });

    it('つよい ＞ ふつう ＞ やさしい', () => {
        expect(duel('strong', 'normal', 40)).toBeGreaterThan(20);
        expect(duel('normal', 'easy', 20)).toBeGreaterThan(15);
    });

    it('つよいは、2〜4人の試合を最後まで打てる', () => {
        for (const count of [2, 3, 4]) {
            const game = new Game(players(count), { seed: count, rounds: 4 });
            for (let i = 0; i < 20000 && !game.isOver(); i++) expect(runCpuStep(game, game.actor(), PROFILES.strong)).toBe(true);
            expect(game.isOver()).toBe(true);
        }
    });

    it('見えない札を混ぜ直しても、手は変わらない', () => {
        const game = new Game(players(3), { seed: 9 });
        const rng = createRandom(5);
        for (let step = 0; step < 150 && !game.isOver(); step++) {
            const seat = game.actor();
            const command = chooseCommand(game, seat, PROFILES.strong);
            const others = game.players.filter(p => p.id !== seat);
            const kept = { stock: game.stock, hands: others.map(p => p.hand) };
            const pool = shuffle([...game.stock, ...others.flatMap(p => p.hand.filter(c => !p.known.includes(c)))], rng);
            for (const p of others) p.hand = [...p.known, ...pool.splice(0, p.hand.length - p.known.length)];
            game.stock = pool;
            expect(chooseCommand(game, seat, PROFILES.strong)).toEqual(command);
            game.stock = kept.stock;
            others.forEach((p, i) => { p.hand = kept.hands[i]; });
            runCpuStep(game, seat, PROFILES.strong);
        }
    });
});
