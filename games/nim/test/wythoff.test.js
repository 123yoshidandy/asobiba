import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { coldPair, isCold, isqrt, legalMoves, applyMove, winningMoves, BOTH } from '../public/js/nim-math.js';
import { runCpuStep, suggest, PROFILES } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }];

describe('ワイソフのゲーム', () => {
    it('負けの形は整数だけで求め、総当たりと一致する', () => {
        expect([1, 2, 3, 4, 5].map(coldPair)).toEqual([[1, 2], [3, 5], [4, 7], [6, 10], [8, 13]]);
        for (let n = 0; n < 2000; n++) expect(isqrt(n)).toBe(Math.floor(Math.sqrt(n)));
        const memo = new Map();
        const wins = (piles) => {
            const key = piles.join();
            if (!memo.has(key)) memo.set(key, legalMoves(piles, 0, true).some(m => !wins(applyMove(piles, m))));
            return memo.get(key);
        };
        for (let a = 0; a <= 16; a++) {
            for (let b = 0; b <= 16; b++) expect(isCold([a, b])).toBe(!wins([a, b]));
        }
    });

    it('2山で、両方から同じ数を取れる。上限はない', () => {
        const game = new Game(players, { seed: 1, rule: 'wythoff', piles: 5, limit: 3 });
        expect(game.piles).toEqual([7, 12]);
        expect(game.limit).toBe(0);
        expect(game.applyCommand(0, { type: 'take', pile: BOTH, count: 8 })).toBe(false);
        expect(game.applyCommand(0, { type: 'take', pile: BOTH, count: 3 })).toBe(true);
        expect(game.piles).toEqual([4, 9]);
        expect(game.players[0].taken).toBe(6);
    });

    it('ほかの勝ち方では、両方から取れない', () => {
        const game = new Game(players, { seed: 1 });
        expect(game.applyCommand(0, { type: 'take', pile: BOTH, count: 1 })).toBe(false);
    });

    it('ヒントは負けの形を渡す', () => {
        const game = new Game(players, { seed: 1, rule: 'wythoff' });
        const hint = suggest(game, 0);
        expect(isCold(applyMove(game.piles, hint))).toBe(true);
        expect(winningMoves(game.piles, { wythoff: true }).length).toBeGreaterThan(0);
    });

    it('どの強さでも最後まで進み、記録から再現できる', () => {
        for (const profile of Object.values(PROFILES)) {
            const game = new Game(players, { seed: 4, rule: 'wythoff', layout: 'random', maxStones: 9 });
            expect(game.piles.length).toBe(2);
            let steps = 0;
            while (!game.isOver() && steps++ < 100) expect(runCpuStep(game, game.turn, profile)).toBe(true);
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).winners).toEqual(game.winners);
            expect(createGameView(game, 0).wythoff).toBe(true);
        }
    });

    it('部屋の設定で選べる', () => {
        const settings = definition.settings.validate({ rule: 'wythoff' }, definition.settings.defaults());
        expect(settings.rule).toBe('wythoff');
    });
});
