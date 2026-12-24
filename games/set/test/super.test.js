import { describe, it, expect } from 'vitest';
import Game, { isSuperSet, findSuperSets, thirdCard, SUPER_BOARD } from '../public/js/game.js';
import { runCpuUntil, suggest } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }];

describe('スーパーセット', () => {
    it('2組の3枚目が同じ4枚。総当たりと一致する', () => {
        const a = 0;
        const b = 1;
        const x = thirdCard(a, b);
        const c = 10;
        const d = thirdCard(c, x);
        expect(isSuperSet(a, b, c, d)).toBe(true);
        expect(isSuperSet(d, a, c, b)).toBe(true);
        expect(isSuperSet(a, b, x, c)).toBe(false);
        const board = new Game(players, { seed: 3, variant: 'super' }).board;
        let count = 0;
        for (let i = 0; i < board.length; i++) for (let j = i + 1; j < board.length; j++) for (let k = j + 1; k < board.length; k++) for (let l = k + 1; l < board.length; l++) {
            if (isSuperSet(board[i], board[j], board[k], board[l])) count++;
        }
        expect(findSuperSets(board).length).toBe(count);
    });

    it('9枚で始まり、4枚を取る。3枚の組は断る', () => {
        const game = new Game([{ name: 'a' }], { seed: 5, variant: 'super' });
        expect(game.board.length).toBeGreaterThanOrEqual(SUPER_BOARD);
        expect(game.applyCommand(0, { type: 'claim', cards: game.board.slice(0, 3), t: 0 })).toBe(false);
        expect(game.applyCommand(0, suggest(game, 0) && { ...suggest(game, 0), t: 10 })).toBe(true);
        expect(game.players[0].score).toBe(1);
        expect(game.deck.length).toBeLessThanOrEqual(81 - SUPER_BOARD - 4);
    });

    it('CPU どうしで最後まで進み、記録から再現できる。ビューに山札はない', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const game = new Game(players, { seed, mode: 'cpu', variant: 'super' });
            runCpuUntil(game, Number.MAX_SAFE_INTEGER, 1000);
            expect(game.isOver).toBe(true);
            expect(findSuperSets(game.board).length).toBe(0);
            expect(Game.replay(players, { seed, mode: 'cpu', variant: 'super' }, game.commands).board).toEqual(game.board);
            expect('deck' in createGameView(game, 0)).toBe(false);
        }
        expect(definition.settings.validate({ variant: 'super' }, definition.settings.defaults()).variant).toBe('super');
    });
});
