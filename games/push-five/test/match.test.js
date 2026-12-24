import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, suggest, decide, normalizeLevel } from '../public/js/cpu-player.js';

const players = (level = 'normal') => [{ name: 'A', isCPU: true, cpuLevel: level }, { name: 'B', isCPU: true, cpuLevel: level }];
const play = (game, max = 1000) => {
    for (let i = 0; i < max && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
    return game;
};

describe('記録からの再現', () => {
    it('CPU どうしが最後まで進み、記録から同じ局面になる', () => {
        for (const level of ['easy', 'normal']) {
            const game = play(new Game(players(level)));
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(createGameView(again, 0)).toEqual(createGameView(game, 0));
        }
    });

    it('断る操作は状態を変えない', () => {
        const game = new Game(players());
        const before = JSON.stringify(createGameView(game, 0));
        for (const command of [null, { type: 'x' }, { type: Object.keys({ toString: 1 })[0] }]) expect(game.applyCommand(0, command)).toBe(false);
        expect(game.applyCommand(1, game.legal()[0])).toBe(false);
        expect(JSON.stringify(createGameView(game, 0))).toBe(before);
    });
});

describe('CPU', () => {
    it('知らない強さは ふつう', () => {
        expect(normalizeLevel('?')).toBe('normal');
    });

    it('同じ局面なら同じ手で、合法手を選ぶ', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const view = createGameView(new Game(players()), 0);
            const command = decide(view, level);
            expect(decide(view, level)).toEqual(command);
            expect(view.legal).toContainEqual(command);
        }
    });

    it('人の番でなければヒントを出さない', () => {
        const game = new Game(players());
        expect(suggest(game, 1)).toBeNull();
    });
});
