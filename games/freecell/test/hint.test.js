import { describe, it, expect } from 'vitest';
import { createGame, applyCommand } from '../public/js/game.js';
import { suggest, commandText, cardText, undoCountToSolvable } from '../public/js/hint.js';
import { makeGame, stuckGame } from './helpers.js';

describe('ヒント', () => {
    it('ヒントの手を打ち続けると、上がる', () => {
        const game = createGame({ number: 1 });
        for (let step = 0; step < 400 && !game.won; step++) {
            const hint = suggest(game);
            expect(hint.kind).toBe('solver');
            expect(applyCommand(game, hint.command).ok).toBe(true);
        }
        expect(game.won).toBe(true);
    });

    it('上がった局面では、すすめる手がない', () => {
        const game = createGame({ number: 1 });
        game.won = true;
        expect(suggest(game)).toEqual({ kind: 'none', command: null, undo: null });
    });

    it('上がれない局面では、dead と答える（戻す手数は、記録がなければ分からない）', () => {
        expect(suggest(stuckGame())).toEqual({ kind: 'dead', command: null, undo: null });
    });

    it('上限が小さくて手順が決まらないときは、よさそうな手を添えて guess と答える', () => {
        const hint = suggest(createGame({ number: 31 }), { maxNodes: 1 });
        expect(hint.kind).toBe('guess');
        expect(applyCommand(createGame({ number: 31 }), hint.command).ok).toBe(true);
    });

    it('何手戻せば上がれるか：最初から上がれない問題は、分からない', () => {
        expect(undoCountToSolvable(makeGame({}))).toBe(null);
    });

    it('すすめる手を、短い文にする', () => {
        const game = makeGame({ cells: 'S2', cols: ['H9', 'C8 D8', 'S7'], foundations: { S: 1 } });
        expect(cardText(0)).toBe('♠A');
        expect(commandText(game, { type: 'move', from: 'c0', to: 'f', count: 1 })).toBe('♠2 を組札へ');
        expect(commandText(game, { type: 'move', from: 't1', to: 'c', count: 1 })).toBe('♦8 をフリーセルへ');
        expect(commandText(game, { type: 'move', from: 't1', to: 't0', count: 1 })).toBe('♦8 を ♥9 の上へ');
        expect(commandText(game, { type: 'move', from: 't2', to: 't5', count: 1 })).toBe('♠7 を空いた列へ');
    });
});
