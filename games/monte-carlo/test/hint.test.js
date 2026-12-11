import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, cloneGame, mixSeed, legalCommands } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { suggest, undoCountToSolvable, commandText, cardText } from '../public/js/hint.js';
import { makeGame, c } from './helpers.js';

// 上がれる局面から、手を選び間違えて上がれなくなる局面を探す（シードを順に調べる。決まった結果になる）
function findMistake() {
    for (let i = 0; i < 200; i++) {
        const game = createGame({ seed: mixSeed(5, i) });
        if (solve(game).status !== 'solved') continue;
        for (const command of legalCommands(game)) {
            const after = cloneGame(game);
            applyCommand(after, command);
            if (solve(after).status === 'unsolvable') return { game, after, command };
        }
    }
    throw new Error('見つからない');
}

describe('ヒント', () => {
    it('上がれる局面では、上がりまでの手順の最初の手をすすめる', () => {
        const game = createGame({ seed: mixSeed(1, 3) });
        const hint = suggest(game);
        expect(hint.kind).toBe('solver');
        expect(legalCommands(game)).toContainEqual(hint.command);
    });

    it('ヒントの手を打ち続けると、上がる', () => {
        let seed;
        for (let i = 0; ; i++) {
            seed = mixSeed(2026, i);
            if (solve(createGame({ seed }), { maxNodes: 5000 }).status === 'solved') break;
        }
        const game = createGame({ seed });
        for (let step = 0; step < 40 && !game.won; step++) {
            const hint = suggest(game);
            expect(hint.kind).toBe('solver');
            expect(applyCommand(game, hint.command).ok).toBe(true);
        }
        expect(game.won).toBe(true);
    });

    it('上がれなくなった局面では、何手戻せばよいかを返す', () => {
        const { game, after } = findMistake();
        expect(after.commands).toHaveLength(1);
        expect(undoCountToSolvable(after)).toBe(1);
        expect(suggest(after)).toEqual({ kind: 'dead', command: null, undo: 1 });
        // 戻した局面では、すすめる手が、上がれる手になる
        const hint = suggest(game);
        const next = cloneGame(game);
        applyCommand(next, hint.command);
        expect(solve(next).status).toBe('solved');
    });

    it('stateAt を渡すと、その局面を使って戻す手数を数える', () => {
        const { game, after } = findMistake();
        const stateAt = (length) => (length === 0 ? game : after);
        expect(undoCountToSolvable(after, { stateAt })).toBe(1);
    });

    it('最初から上がれない局面では、戻す手数は分からない', () => {
        const game = makeGame({ grid: 'S5 H6' });
        expect(undoCountToSolvable(game)).toBeNull();
        expect(suggest(game).kind).toBe('dead');
    });

    it('手順が決まらないときは、できる手のうちの1つを「よさそうな手」としてすすめる', () => {
        const game = createGame({ seed: mixSeed(1, 3) });
        const hint = suggest(game, { maxNodes: 1 });
        expect(['solver', 'guess']).toContain(hint.kind);
        expect(legalCommands(game)).toContainEqual(hint.command);
    });

    it('上がっていれば、すすめる手はない', () => {
        const game = makeGame({ grid: 'S7 H7' });
        applyCommand(game, { type: 'remove', a: 0, b: 1 });
        expect(suggest(game)).toEqual({ kind: 'none', command: null, undo: null });
    });
});

describe('操作の文', () => {
    it('札と操作を短い文にする', () => {
        expect(cardText(c('SA'))).toBe('♠A');
        expect(cardText(c('HT'))).toBe('♥10');
        const game = makeGame({ grid: 'S7 H7 D2' });
        expect(commandText(game, { type: 'remove', a: 0, b: 1 })).toBe('♠7 と ♥7 を取る');
        expect(commandText(game, { type: 'remove', a: 0, b: 9 })).toBe('札を取る');
    });
});
