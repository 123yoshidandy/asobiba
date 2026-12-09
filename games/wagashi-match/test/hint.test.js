import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalMoves, cloneGame, KIND_STAR, SPECIAL } from '../public/js/game.js';
import { suggest, commandText, directionText } from '../public/js/hint.js';
import { customGame } from './helpers.js';

const [A, B, C, D, E] = [0, 1, 2, 3, 4];

describe('ヒント', () => {
    it('すすめる手は、動かせる手で、いちばん点が増える', () => {
        for (let seed = 1; seed <= 10; seed++) {
            const game = createGame({ seed, mode: 'moves' });
            const hint = suggest(game);
            expect(hint.kind).toBe('move');
            const gains = legalMoves(game).map(move => {
                const trial = cloneGame(game);
                applyCommand(trial, { type: 'swap', ...move });
                return trial.score - game.score;
            });
            expect(hint.gain).toBe(Math.max(...gains));
            const trial = cloneGame(game);
            expect(applyCommand(trial, hint.command).ok).toBe(true);
            expect(trial.score - game.score).toBe(hint.gain);
        }
    });

    it('同じ局面には、いつも同じ手をすすめる', () => {
        const game = createGame({ seed: 5 });
        expect(suggest(game)).toEqual(suggest(cloneGame(game)));
    });

    it('局面を変えない', () => {
        const game = createGame({ seed: 6 });
        const before = JSON.stringify(game);
        suggest(game);
        expect(JSON.stringify(game)).toBe(before);
    });

    it('ヒントの手を打ち続けると、ランダムに打つよりずっと高い点になる', () => {
        let hinted = 0;
        let random = 0;
        for (let seed = 1; seed <= 8; seed++) {
            const a = createGame({ seed, mode: 'moves' });
            const b = createGame({ seed, mode: 'moves' });
            while (!a.over) applyCommand(a, suggest(a).command);
            for (let i = 0; !b.over; i++) applyCommand(b, { type: 'swap', ...legalMoves(b)[(i * 5 + seed) % legalMoves(b).length] });
            hinted += a.score;
            random += b.score;
        }
        expect(hinted).toBeGreaterThan(random * 1.5);
    });

    it('終わった局面では、すすめる手がない', () => {
        const game = createGame({ seed: 1, mode: 'relax' });
        applyCommand(game, { type: 'end' });
        expect(suggest(game)).toEqual({ kind: 'none', command: null, gain: 0 });
    });

    it('金平糖があれば、それを使う手も選べる', () => {
        const game = customGame([[B, A, B, C], [D, KIND_STAR, E, A], [C, A, B, E]], { specials: { 5: SPECIAL.STAR } });
        const hint = suggest(game);
        expect(hint.kind).toBe('move');
        expect(hint.gain).toBeGreaterThanOrEqual(40);
    });
});

describe('操作の説明', () => {
    it('入れ替える向き', () => {
        const game = createGame({ seed: 1 });
        expect(directionText(game, 8, 9)).toBe('右へ');
        expect(directionText(game, 9, 8)).toBe('左へ');
        expect(directionText(game, 8, 15)).toBe('下へ');
        expect(directionText(game, 15, 8)).toBe('上へ');
        expect(directionText(game, 8, 10)).toBe('');
    });

    it('消えた数・連鎖・特別な和菓子・点を説明する', () => {
        const game = customGame([[A, A, B, A, C], [C, D, E, B, D]]);
        const text = commandText(game, { type: 'swap', a: 2, b: 3 });
        expect(text).toMatch(/^大福を右へ：\d+個消した/);
        expect(text).toMatch(/\+\d+点）$/);
        const four = customGame([[A, A, B, A, D], [E, B, A, C, E]]);
        expect(commandText(four, { type: 'swap', a: 2, b: 7 })).toContain('特別な和菓子ができた');
        expect(commandText(game, { type: 'end' })).toBe('おわり');
    });

    it('説明しても、局面は変わらない', () => {
        const game = customGame([[A, A, B, A, C], [C, D, E, B, D]]);
        const before = JSON.stringify(game);
        commandText(game, { type: 'swap', a: 2, b: 3 });
        expect(JSON.stringify(game)).toBe(before);
    });
});
