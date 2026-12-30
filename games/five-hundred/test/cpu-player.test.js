import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import { createRandom, shuffle } from '../public/js/random.js';

const table = (level, seed) => new Game([0, 1, 2, 3].map(i => ({ name: `CPU${i + 1}`, isCPU: true, cpuLevel: level })), { seed });

describe('CPU', () => {
    it('ふつうは、やさしいに勝ち越す', () => {
        let score = 0;
        for (let i = 0; i < 8; i++) {
            const game = new Game([0, 1, 2, 3].map(s => ({ name: `CPU${s + 1}`, isCPU: true, cpuLevel: (s + i) % 2 ? 'easy' : 'normal' })), { seed: 30 + i });
            for (let step = 0; step < 4000 && !game.isOver(); step++) runCpuStep(game);
            if (game.winners.length) score += (game.winners[0] + i) % 2 ? -1 : 1;
        }
        expect(score).toBeGreaterThan(0);
    });

    it('つよいだけでも、捨てる3枚を選びながら最後まで進む', () => {
        const game = table('strong', 11);
        for (let step = 0; step < 4000 && !game.isOver(); step++) expect(runCpuStep(game)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.commands.some(c => c.command.type === 'discard')).toBe(true);
    });

    it('見えない札（ほかの人の手札と場の3枚）を配り直しても、手は変わらない', () => {
        const game = table('strong', 3);
        const random = createRandom(7);
        for (let step = 0; step < 14; step++) {
            const seat = game.turn;
            const before = chooseCpuCommand(game, seat);
            const others = game.players.filter(p => p.id !== seat);
            const kept = others.map(p => p.hand);
            const kitty = game.kitty;
            const pool = shuffle([...others.flatMap(p => p.hand), ...kitty], random);
            others.forEach(p => { p.hand = pool.splice(0, p.hand.length); });
            game.kitty = pool;
            expect(chooseCpuCommand(game, seat, PROFILES.strong)).toEqual(before);
            others.forEach((p, i) => { p.hand = kept[i]; });
            game.kitty = kitty;
            runCpuStep(game);
        }
    });
});
