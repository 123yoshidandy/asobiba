import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, neighborsOf, isEdgePiece, trayPieces, rowColOf } from '../public/js/game.js';
import { suggest, commandText } from '../public/js/hint.js';

describe('ヒント', () => {
    it('何もはまっていないときは、角のピースをすすめる', () => {
        for (const seed of [1, 2, 3, 4, 5]) {
            const game = createGame({ seed, count: 48 });
            const hint = suggest(game);
            expect(hint.kind).toBe('start');
            const { r, c } = rowColOf(game, hint.piece);
            expect([0, game.rows - 1]).toContain(r);
            expect([0, game.cols - 1]).toContain(c);
        }
    });

    it('はまっているピースの隣になるピースを、先にすすめる', () => {
        const game = createGame({ seed: 4, count: 24 });
        applyCommand(game, { type: 'place', piece: 8 });
        const hint = suggest(game);
        expect(hint.kind).toBe('join');
        expect(neighborsOf(game, hint.piece)).toContain(8);
        expect(hint.joins).toBe(1);
    });

    it('隣が多いピースを優先する', () => {
        const game = createGame({ seed: 4, count: 24 }); // 6×4
        for (const piece of [7, 9, 14]) applyCommand(game, { type: 'place', piece });
        expect(suggest(game).piece).toBe(8);
        expect(suggest(game).joins).toBe(3);
    });

    it('すすめるのは、まだトレイにあるピースで、同じ局面なら同じ答え', () => {
        const game = createGame({ seed: 11, count: 96 });
        for (let i = 0; i < 60; i++) {
            const hint = suggest(game);
            expect(trayPieces(game)).toContain(hint.piece);
            expect(suggest(game)).toEqual(hint);
            applyCommand(game, { type: 'place', piece: hint.piece });
        }
    });

    it('ヒントに従えば、最後まではまる', () => {
        const game = createGame({ seed: 21, count: 48 });
        while (!game.won) applyCommand(game, { type: 'place', piece: suggest(game).piece });
        expect(game.remaining).toBe(0);
        expect(suggest(game).kind).toBe('none');
    });

    it('縁のピースを内側より先にすすめる（隣の数が同じなら）', () => {
        const game = createGame({ seed: 6, count: 48 });
        applyCommand(game, { type: 'place', piece: 0 });
        applyCommand(game, { type: 'place', piece: 9 });
        const hint = suggest(game);
        expect(hint.joins).toBeGreaterThan(0);
        expect(isEdgePiece(game, hint.piece) || hint.joins > 1).toBe(true);
    });

    it('操作の説明', () => {
        const game = createGame({ seed: 1, count: 12 });
        expect(commandText(game, { type: 'place', piece: 5 })).toBe('2行2列をはめた');
        applyCommand(game, { type: 'place', piece: 5 });
        expect(commandText(game, { type: 'place', piece: 6 })).toBe('2行3列をはめた（1つとつながる）');
    });
});
