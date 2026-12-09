import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, cloneGame, mixSeed, legalCommands } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { suggest, undoCountToSolvable, commandText, cardText } from '../public/js/hint.js';
import { makeGame, c } from './helpers.js';

// 6♦ と 7♥ を取れば上がれるが、めくった 6♣ を 7♥ に合わせると、6♦ の相手がいなくなる局面
const trapGame = () => makeGame({ pyramid: 'SK D6 H7', waste: 'C6' });

describe('ヒント', () => {
    it('上がれる局面では、上がりまでの手順の最初の手をすすめる', () => {
        const hint = suggest(trapGame());
        expect(hint.kind).toBe('solver');
        // めくった 6♣ を 7♥ に合わせると詰むので、場の 6♦ と 7♥ をすすめる
        expect(hint.command).toEqual({ type: 'remove', a: 'p1', b: 'p2' });
    });

    it.each([1, 2, 0])('ヒントの手を打ち続けると、上がる（めくり直し %i）', (redeals) => {
        let seed;
        for (let i = 0; ; i++) {
            seed = mixSeed(2026, i);
            if (solve(createGame({ seed, redeals }), { maxNodes: 5000 }).status === 'solved') break;
        }
        const game = createGame({ seed, redeals });
        for (let step = 0; step < 400 && !game.won; step++) {
            const hint = suggest(game);
            expect(hint.kind).toBe('solver');
            expect(applyCommand(game, hint.command).ok).toBe(true);
        }
        expect(game.won).toBe(true);
    });

    it('上がれなくなった局面では、何手戻せばよいかを返す', () => {
        const before = trapGame();
        const after = cloneGame(before);
        applyCommand(after, { type: 'remove', a: 'w', b: 'p2' });
        const stateAt = (length) => (length === 0 ? before : after);
        expect(solve(after).status).toBe('unsolvable');
        expect(undoCountToSolvable(after, { stateAt })).toBe(1);
        expect(suggest(after, { stateAt })).toEqual({ kind: 'dead', command: null, undo: 1 });
    });

    it('最初から上がれない局面では、戻す手数は分からない', () => {
        const game = makeGame({ pyramid: 'S5 H5' });
        expect(undoCountToSolvable(game)).toBeNull();
        expect(suggest(game).kind).toBe('dead');
    });

    it('手順が決まらないときは、できる手のうちの1つを「よさそうな手」としてすすめる', () => {
        const game = createGame({ seed: 4 });
        const hint = suggest(game, { maxNodes: 1 });
        expect(['solver', 'guess']).toContain(hint.kind);
        expect(legalCommands(game)).toContainEqual(hint.command);
    });

    it('上がっていれば、すすめる手はない', () => {
        const game = makeGame({ pyramid: 'SK' });
        applyCommand(game, { type: 'remove', a: 'p0' });
        expect(suggest(game)).toEqual({ kind: 'none', command: null, undo: null });
    });
});

describe('操作の文', () => {
    it('札と操作を短い文にする', () => {
        expect(cardText(c('SA'))).toBe('♠A');
        expect(cardText(c('HT'))).toBe('♥10');
        const game = makeGame({ pyramid: 'SK D6 H7', waste: 'C6', stock: 'D2' });
        expect(commandText(game, { type: 'draw' })).toBe('山札をめくる');
        expect(commandText(game, { type: 'remove', a: 'p1', b: 'p2' })).toBe('♦6 と ♥7 を取る');
        expect(commandText(game, { type: 'remove', a: 'w', b: 'p2' })).toBe('♣6 と ♥7 を取る');
        const king = makeGame({ pyramid: 'SK' });
        expect(commandText(king, { type: 'remove', a: 'p0' })).toBe('♠K を取る');
        expect(commandText(makeGame({ pyramid: 'SA', waste: 'D2' }), { type: 'draw' })).toBe('めくった札を山札に戻す');
    });
});
