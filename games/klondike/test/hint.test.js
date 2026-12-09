import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, cloneGame, mixSeed } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { suggest, undoCountToSolvable, commandText, cardText } from '../public/js/hint.js';
import { trapGame, stuckGame, c } from './helpers.js';

describe('ヒント', () => {
    it('上がれる局面では、上がりまでの手順の最初の手をすすめる', () => {
        const game = trapGame();
        const hint = suggest(game);
        expect(hint.kind).toBe('solver');
        // 4♥ を 5♠ に重ねると詰むので、5♠ を組札に置く手をすすめる
        expect(hint.command).toEqual({ type: 'move', from: 't0', to: 'f', count: 1 });
    });

    it.each([1, 3])('ヒントの手を打ち続けると、上がる（%i枚めくり）', (draw) => {
        let seed;
        for (let i = 0; ; i++) {
            seed = mixSeed(2026, i);
            if (solve(createGame({ seed, draw }), { maxNodes: 5000 }).status === 'solved') break;
        }
        const game = createGame({ seed, draw });
        for (let step = 0; step < 600 && !game.won; step++) {
            const hint = suggest(game);
            expect(hint.kind).toBe('solver');
            expect(applyCommand(game, hint.command).ok).toBe(true);
        }
        expect(game.won).toBe(true);
    });

    it('上がれなくなった局面では、何手戻せばよいかを返す', () => {
        const before = trapGame();
        const after = cloneGame(before);
        applyCommand(after, { type: 'move', from: 'w', to: 't0', count: 1 });
        const stateAt = (length) => (length === 0 ? before : after);
        expect(undoCountToSolvable(after, { stateAt })).toBe(1);
        expect(suggest(after, { stateAt })).toEqual({ kind: 'dead', command: null, undo: 1 });
    });

    it('最初から上がれない局面では、戻す手数は分からない', () => {
        expect(suggest(stuckGame())).toEqual({ kind: 'dead', command: null, undo: null });
    });

    it('手順が決まらないときも、ルールに通る手をすすめる', () => {
        const game = createGame({ seed: 31, draw: 1 });
        const hint = suggest(game, { maxNodes: 1 });
        expect(hint.kind).toBe('guess');
        expect(applyCommand(game, hint.command).ok).toBe(true);
    });

    it('局面を書き換えない。上がったあとは何もすすめない', () => {
        const game = trapGame();
        const before = JSON.stringify(game);
        suggest(game);
        expect(JSON.stringify(game)).toBe(before);
        for (const command of solve(game).commands) applyCommand(game, command);
        expect(suggest(game)).toEqual({ kind: 'none', command: null, undo: null });
    });
});

describe('手の説明', () => {
    it('札と行き先を短い文にする', () => {
        const game = trapGame();
        expect(cardText(c('ST'))).toBe('♠10');
        expect(commandText(game, { type: 'move', from: 't0', to: 'f', count: 1 })).toBe('♠5 を組札へ');
        expect(commandText(game, { type: 'move', from: 'w', to: 't0', count: 1 })).toBe('♥4 を ♠5 の上へ');
        expect(commandText(game, { type: 'draw' })).toBe('めくった札を山札に戻す');
        expect(commandText(createGame({ seed: 1 }), { type: 'draw' })).toBe('山札をめくる');
    });
});
