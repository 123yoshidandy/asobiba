import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalCommands, mixSeed } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { suggest, rescueSteps, commandText, cardText } from '../public/js/hint.js';
import { makeGame, suitRun } from './helpers.js';

describe('ヒント', () => {
    it('上がれる局面では、上がりまでの手順の最初の手をすすめる', () => {
        const game = makeGame({ sets: 7, tableau: [['', suitRun('S').replace(/ SA$/, '')], ['', 'SA']] });
        expect(suggest(game)).toEqual({ kind: 'solver', command: { type: 'move', from: 1, to: 0, count: 1 } });
    });

    it('ヒントの手を打ち続けると、上がる（マーク1種類）', () => {
        let seed;
        for (let i = 0; ; i++) {
            seed = mixSeed(2026, i);
            if (solve(createGame({ seed, suits: 1 }), { maxNodes: 30000 }).status === 'solved') break;
        }
        const game = createGame({ seed, suits: 1 });
        for (let step = 0; step < 700 && !game.won; step++) {
            const hint = suggest(game);
            expect(hint.kind).toBe('solver');
            expect(applyCommand(game, hint.command).ok).toBe(true);
        }
        expect(game.won).toBe(true);
    });

    // 毎回探し直すと、同じ札が列と空いた列を行き来していた配置
    it('見つけた手順を覚えていて、同じ札が行き来しない', () => {
        for (const seed of [4189811514, 2648905339]) {
            const game = createGame({ seed, suits: 1 });
            for (let step = 0; step < 300 && !game.won; step++) applyCommand(game, suggest(game).command);
            expect(game.won).toBe(true);
        }
    });

    it('手順が見つからなくなったら、何手戻せば見つかるかを返す', () => {
        const game = createGame({ seed: 4189811514, suits: 1 });
        const run = () => {
            const steps = rescueSteps(game, { maxNodes: 0 });
            let next = steps.next();
            while (!next.done) next = steps.next();
            return next.value;
        };
        expect(run()).toBe(null); // まだ1手も打っていない
        for (let step = 0; step < 5; step++) applyCommand(game, suggest(game).command);
        expect(run()).toBe(1); // 覚えた手順の上にいた局面まで
    });

    it('手順が見つからないときは、打てる手の中から、よさそうな手をすすめる', () => {
        const game = createGame({ seed: 5, suits: 4 });
        const hint = suggest(game, { maxNodes: 2000 });
        expect(hint.kind).toBe('guess');
        expect(JSON.stringify(legalCommands(game))).toContain(JSON.stringify(hint.command));
    });

    it('動かせる手がなければ、何もすすめない', () => {
        // すべての列の上が K と 3 で、どの札も、ほかの札に重ならない。山札もない
        const game = makeGame({ tableau: [['', 'SK'], ['', 'HK'], ['', 'DK'], ['', 'CK'], ['', "'SK"], ['', "'HK"], ['', "'DK"], ['', "'CK"], ['', 'S3'], ['', 'H3']] });
        expect(legalCommands(game)).toEqual([]);
        expect(suggest(game)).toEqual({ kind: 'none', command: null });
        expect(suggest({ ...game, won: true })).toEqual({ kind: 'none', command: null });
    });

    it('手を短い文にする', () => {
        const game = makeGame({ tableau: [['', 'S9 S8 S7'], ['', 'HT'], []] });
        expect(cardText(game.tableau[0].up[0], 4)).toBe('♠9');
        expect(commandText(game, { type: 'move', from: 0, to: 1, count: 3 })).toBe('♠9から3枚 を ♥10 の上へ');
        expect(commandText(game, { type: 'move', from: 0, to: 2, count: 1 })).toBe('♠7 を空いた列へ');
        expect(commandText(game, { type: 'deal' })).toBe('山札から10枚を配る');
    });
});
