import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, exactChance, PROFILES } from '../public/js/cpu-player.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';

const cpus = (n) => Array.from({ length: n }, (_, i) => ({ name: `C${i}`, isCPU: true }));

// 最初の人が席0になるシードで作り、サイコロを置きかえる
function setup(hands, options = { spot: true, wild: false }) {
    for (let seed = 1; ; seed++) {
        const g = new Game(cpus(hands.length), { seed, ...options });
        if (g.start !== 0) continue;
        hands.forEach((dice, s) => { g.players[s].dice = dice; g.players[s].count = dice.length; });
        return g;
    }
}

describe('ぴったり', () => {
    it('ちょうどなら指摘した人のサイコロが1個戻り、次は指摘した人から', () => {
        const g = setup([[3, 3, 2, 4, 5], [3, 6, 6, 6]]);
        expect(g.applyCommand(0, { type: 'bid', count: 3, face: 3 })).toBe(true);
        expect(g.applyCommand(1, { type: 'spot' })).toBe(true);
        expect(g.players.map(p => p.count)).toEqual([5, 5]);
        expect(g.current).toBe(1);
        const reveal = createGameView(g, 0).events.find(e => e.type === 'reveal');
        expect(reveal).toMatchObject({ spot: true, exact: true, gained: true, loser: null, total: 3 });
    });

    it('5個持っていれば増えない。違えば指摘した人が1個失う', () => {
        const full = setup([[3, 3, 2, 4, 5], [3, 6, 6, 6, 6]]);
        full.applyCommand(0, { type: 'bid', count: 3, face: 3 });
        full.applyCommand(1, { type: 'spot' });
        expect(full.players.map(p => p.count)).toEqual([5, 5]);
        expect(full.logs.join('\n')).toContain('増えません');
        const miss = setup([[3, 3, 2, 4, 5], [3, 6, 6, 6, 6]]);
        miss.applyCommand(0, { type: 'bid', count: 2, face: 3 });
        miss.applyCommand(1, { type: 'spot' });
        expect(miss.players.map(p => p.count)).toEqual([5, 4]);
    });

    it('使わない対戦と最初の人は指摘できず、今までの保存の形は変わらない', () => {
        const off = setup([[1, 2, 3, 4, 5], [1, 2, 3, 4, 5]], { wild: false });
        off.applyCommand(0, { type: 'bid', count: 1, face: 2 });
        expect(off.applyCommand(1, { type: 'spot' })).toBe(false);
        expect(Object.keys(off.persist().options)).toEqual(['seed', 'wild']);
        expect(createGameView(off, 0).spot).toBe(false);
        const on = setup([[1, 2, 3, 4, 5], [1, 2, 3, 4, 5]]);
        expect(on.applyCommand(0, { type: 'spot' })).toBe(false);
    });

    it('CPU はちょうどになりやすければ指摘し、見込みがなければ指摘しない', () => {
        const g = setup([[2, 2, 2, 2, 2], [6, 6, 6, 6, 6]]);
        g.applyCommand(0, { type: 'bid', count: 5, face: 6 });
        expect(exactChance(g, 1, g.bid, PROFILES.strong)).toBeGreaterThan(0);
        expect(chooseCpuCommand(g, 1, PROFILES.strong).type).not.toBe('spot');
        const h = setup([[2, 2, 2, 2, 2], [6]]);
        h.applyCommand(0, { type: 'bid', count: 6, face: 3 });
        expect(chooseCpuCommand(h, 1, PROFILES.strong).type).toBe('doubt');
    });

    it('どの強さも終局まで進み、記録から再現でき、つよいはふつうに勝ち越す', () => {
        for (const profiles of [['easy', 'easy', 'easy'], ['normal', 'normal'], ['strong', 'normal', 'easy', 'random', 'strong']]) {
            const game = playMatch({ profiles, seed: 3, spot: true });
            expect(game.isOver()).toBe(true);
            const { players, options, commands } = game.persist();
            expect(Game.replay(players, options, commands).winner).toBe(game.winner);
        }
        const r = runMatches({ games: 200, profiles: ['strong', 'normal'], spot: true });
        expect(r.stuck).toBe(0);
        expect(r.byLevel.strong).toBeGreaterThan(r.byLevel.normal);
    }, 60000);
});
