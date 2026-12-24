import { describe, it, expect } from 'vitest';
import Game, { legalMoves, openEnds, TILES } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, setup, line, players } from './helpers.js';

const spin = (seed, count = 4) => new Game(players(count), { seed, spinner: true });

describe('四方に伸ばす', () => {
    it('軸の左右の両方に牌がつくまで、上下には出せない', () => {
        const branch = { spinner: '33', arms: { U: [], D: [] } };
        expect(openEnds(line([3, 3], [3, 1]), branch).map(e => e.side)).toEqual(['L', 'R']);
        const table = line([5, 3], [3, 3], [3, 1]);
        expect(openEnds(table, branch).map(e => e.pip)).toEqual([5, 1, 3, 3]);
        expect(legalMoves(['23'], table, null, branch).map(m => m.side)).toEqual(['U', 'D']);
    });

    it('上の列に出すと、外側の目が新しい端になる', () => {
        const game = spin(1);
        setup(game, { table: line([5, 3], [3, 3], [3, 1]), hands: [['23', '00'], ['26'], ['00'], ['00']], turn: 0 });
        game.spinner = '33';
        expect(game.applyCommand(0, { type: 'play', tile: '23', side: 'U' })).toBe(true);
        expect(game.arms.U).toEqual([{ tile: '23', a: 3, b: 2 }]);
        const view = createGameView(game, 1);
        expect(view.legal.moves).toEqual([{ tile: '26', side: 'U' }]);
    });

    it.each(['easy', 'normal', 'strong'])('%s の CPU で最後まで進み、記録から再現できて、牌が重ならない', (level) => {
        for (let seed = 1; seed <= (level === 'strong' ? 3 : 20); seed++) {
            const game = spin(seed, 2 + (seed % 3));
            game.players.forEach(p => { p.isCPU = true; });
            for (let i = 0; i < 200 && !game.isOver(); i++) expect(runCpuStep(game, cpuActors(game)[0], PROFILES[level])).toBe(true);
            expect(game.isOver()).toBe(true);
            const all = [...game.table, ...game.arms.U, ...game.arms.D].map(e => e.tile).concat(game.players.flatMap(p => p.hand));
            expect(new Set(all).size).toBe(all.length);
            expect(all.every(t => TILES.includes(t))).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(Game.replay(saved.players, saved.options, saved.commands).arms).toEqual(game.arms);
        }
    });

    it('ほかの人の手札はビューに入れない。設定のない保存は、列は1本', () => {
        const view = createGameView(spin(2), 0);
        expect(view.hand).toHaveLength(7);
        expect(view.players.every(p => p.remaining.length === 0)).toBe(true);
        const plain = makeGame(1);
        expect(plain.options.spinner).toBeUndefined();
        expect(plain.publicState().arms).toBeUndefined();
    });
});
