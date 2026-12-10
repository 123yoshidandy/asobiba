import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, cloneGame, replay, mixSeed } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { suggest, undoCountToSolvable, commandText, cardText } from '../public/js/hint.js';
import { makeGame, c } from './helpers.js';

describe('ヒント', () => {
    it('上がれる局面では、上がりまでの手順の最初の手をすすめる', () => {
        const game = makeGame('S5 S6 H6 H7 H8');
        const hint = suggest(game);
        expect(hint.kind).toBe('solver');
        expect(applyCommand(cloneGame(game), hint.command).ok).toBe(true);
    });

    it('ヒントの手を打ち続けると、上がる', () => {
        let seed;
        for (let i = 0; ; i++) {
            seed = mixSeed(2026, i);
            if (solve(createGame({ seed }), { maxNodes: 20000 }).status === 'solved') break;
        }
        const game = createGame({ seed });
        for (let step = 0; step < 60 && !game.won; step++) {
            const hint = suggest(game);
            expect(hint.kind).toBe('solver');
            expect(applyCommand(game, hint.command).ok).toBe(true);
        }
        expect(game.won).toBe(true);
    });

    it('上がれなくなった局面では、何手戻せばよいかを返す', () => {
        // ♥A を ♥Q に重ねると、残りの札はもう上がれない。重ねる前は上がれる
        const before = makeGame('D6 HQ HA D2 C2 CQ');
        expect(solve(before).status).toBe('solved');
        const after = cloneGame(before);
        expect(applyCommand(after, { type: 'move', from: 2, to: 1 }).ok).toBe(true);
        expect(solve(after).status).toBe('unsolvable');
        const stateAt = (length) => (length === 0 ? before : after);
        expect(undoCountToSolvable(after, { stateAt })).toBe(1);
        expect(suggest(after, { stateAt })).toEqual({ kind: 'dead', command: null, undo: 1 });
    });

    it('最初から上がれない局面では、戻す手数は分からない', () => {
        expect(suggest(makeGame('S5 H6 D7 C8'))).toEqual({ kind: 'dead', command: null, undo: null });
    });

    it('手順が決まらないときも、ルールに通る手をすすめる', () => {
        const game = createGame({ seed: 31 });
        const hint = suggest(game, { maxNodes: 1 });
        expect(['guess', 'none']).toContain(hint.kind);
        if (hint.kind === 'guess') expect(applyCommand(game, hint.command).ok).toBe(true);
    });

    it('局面を書き換えない。上がったあとは何もすすめない', () => {
        const game = makeGame('S5 S6 H6 H7 H8');
        const before = JSON.stringify(game);
        suggest(game);
        expect(JSON.stringify(game)).toBe(before);
        for (const command of solve(game).commands) applyCommand(game, command);
        expect(suggest(game)).toEqual({ kind: 'none', command: null, undo: null });
    });

    it('操作の列から、戻す手数を探せる（stateAt を省くと再現する）', () => {
        let seed;
        for (let i = 0; ; i++) {
            seed = mixSeed(99, i);
            if (solve(createGame({ seed }), { maxNodes: 20000 }).status === 'solved') break;
        }
        const game = createGame({ seed });
        expect(undoCountToSolvable(game)).toBeNull(); // 手がなければ戻せない
        const solved = solve(game, { maxNodes: 20000 });
        applyCommand(game, solved.commands[0]);
        expect(replay({ seed, commands: game.commands }).piles).toEqual(game.piles);
    });
});

describe('手の説明', () => {
    it('札と行き先を短い文にする', () => {
        const game = makeGame('S5 H6 D7 S8');
        expect(cardText(c('ST'))).toBe('♠10');
        expect(commandText(game, { type: 'move', from: 3, to: 0 })).toBe('♠8 を ♠5 の上へ');
        expect(commandText(game, { type: 'move', from: 3, to: 9 })).toBe('山を動かす');
    });
});
