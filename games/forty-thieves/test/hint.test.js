import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalCommands, mixSeed } from '../public/js/game.js';
import { solve, stateKey, isDeadEnd } from '../public/js/solver.js';
import { suggest, commandText, cardText } from '../public/js/hint.js';
import { makeGame, foundRun } from './helpers.js';

describe('ヒント', () => {
    it('上がれる局面では、上がりまでの手順の最初の手をすすめる', () => {
        const found = Array.from({ length: 8 }, (_, f) => foundRun(f, f === 7 ? 12 : 13));
        const game = makeGame({ found, tableau: ["'CK"] });
        expect(suggest(game)).toEqual({ kind: 'solver', command: { type: 'found', from: 0 } });
    });

    it('ヒントの手を打ち続けると、上がる', () => {
        let seed;
        for (let i = 0; ; i++) {
            seed = mixSeed(2026, i);
            if (solve(createGame({ seed }), { maxNodes: 12000 }).status === 'solved') break;
        }
        const game = createGame({ seed });
        for (let step = 0; step < 900 && !game.won; step++) {
            const hint = suggest(game);
            expect(hint.kind).toBe('solver');
            expect(applyCommand(game, hint.command).ok).toBe(true);
        }
        expect(game.won).toBe(true);
    });

    it('手順が見つからないときは、打てる手の中から、よさそうな手をすすめる', () => {
        const game = createGame({ seed: 5 });
        const hint = suggest(game, { maxNodes: 1500 });
        expect(hint.kind).toBe('guess');
        expect(JSON.stringify(legalCommands(game))).toContain(JSON.stringify(hint.command));
    });

    // 毎回探し直すと、同じ札が行き来していた配置
    it.each([1, 2])('手順が見つからない配置でも、通った局面へ戻る手はすすめない（seed %i）', (seed) => {
        const game = createGame({ seed });
        const seen = new Set([stateKey(game)]);
        for (let step = 0; step < 400 && !game.won; step++) {
            const hint = suggest(game, { maxNodes: 3000 });
            if (!hint.command) break;
            expect(applyCommand(game, hint.command).ok).toBe(true);
            expect(seen.has(stateKey(game)), `${step}手目`).toBe(false);
            seen.add(stateKey(game));
        }
    }, 120000);

    it('山札がなく、並べ替えても進めなければ、行き止まり', () => {
        const stuck = makeGame({ tableau: ['SK', 'HK', 'DK', 'CK', "'SK", "'HK", "'DK", "'CK", 'S3', 'H3'] });
        expect(isDeadEnd(stuck)).toBe(true);
        // 並べ替える手はあるが、何も出てこない
        const shuffle = makeGame({ tableau: ['S9 S8', "'S9", 'DK', 'CK', "'SK", "'HK", "'DK", "'CK", 'HK', 'SK'] });
        expect(legalCommands(shuffle).length).toBeGreaterThan(0);
        expect(isDeadEnd(shuffle)).toBe(true);
        expect(suggest(shuffle)).toEqual({ kind: 'none', command: null });
        expect(isDeadEnd(createGame({ seed: 1 }))).toBe(false);
    });

    it('動かせる手がなければ、何もすすめない', () => {
        // すべての列の一番下が重ならない札で、山札も捨て札もない
        const game = makeGame({ tableau: ['SK', 'HK', 'DK', 'CK', "'SK", "'HK", "'DK", "'CK", 'S3', 'H3'] });
        expect(legalCommands(game)).toEqual([]);
        expect(suggest(game)).toEqual({ kind: 'none', command: null });
        expect(suggest({ ...game, won: true })).toEqual({ kind: 'none', command: null });
    });

    it('手を短い文にする', () => {
        const game = makeGame({ tableau: ['S9 S8 S7', 'D5 HT', ''], waste: 'S2', stock: 'C4' });
        expect(cardText(game.tableau[0][0])).toBe('♠9');
        expect(commandText(game, { type: 'move', from: 0, to: 1 })).toBe('♠7 を ♥10 の上へ');
        expect(commandText(game, { type: 'move', from: 0, to: 2 })).toBe('♠7 を空いた列へ');
        expect(commandText(game, { type: 'found', from: 'w' })).toBe('♠2 を組札へ');
        expect(commandText(game, { type: 'draw' })).toBe('山札を1枚めくる');
    });
});
