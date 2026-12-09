import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, cloneGame, mixSeed } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { suggest, undoCountToSolvable, commandText, cardText } from '../public/js/hint.js';
import { makeGame, c } from './helpers.js';

// 捨て札 5 から、6→5→4→3 の順に取れば上がれる。4 を先に取ると、6 と 3 が離れて詰む
const trapGame = () => makeGame({ columns: 'H6 | D4 | C5 | C3', waste: 'S5' });

describe('ヒント', () => {
    it('上がれる局面では、上がりまでの手順の最初の手をすすめる', () => {
        const hint = suggest(trapGame());
        expect(hint.kind).toBe('solver');
        // 6 を先に取る（4 から取ると詰む）
        expect(hint.command).toEqual({ type: 'take', col: 0 });
    });

    it('ヒントの手を打ち続けると、上がる', () => {
        let seed;
        for (let i = 0; ; i++) {
            seed = mixSeed(2026, i);
            if (solve(createGame({ seed }), { maxNodes: 100000 }).status === 'solved') break;
        }
        const game = createGame({ seed });
        for (let step = 0; step < 100 && !game.won; step++) {
            const hint = suggest(game);
            expect(hint.kind).toBe('solver');
            expect(applyCommand(game, hint.command).ok).toBe(true);
        }
        expect(game.won).toBe(true);
    });

    it('上がれなくなった局面では、何手戻せばよいかを返す', () => {
        const before = trapGame();
        const after = cloneGame(before);
        applyCommand(after, { type: 'take', col: 1 }); // 4 を先に取る
        const stateAt = (length) => (length === 0 ? before : after);
        expect(solve(after).status).toBe('unsolvable');
        expect(undoCountToSolvable(after, { stateAt })).toBe(1);
        expect(suggest(after, { stateAt })).toEqual({ kind: 'dead', command: null, undo: 1 });
    });

    it('最初から上がれない配置では、いちばん減らせる手をすすめる', () => {
        // H9 は取れない。H5・H6 は取れる（残り 1 枚が最少）
        const game = makeGame({ columns: 'H9 | H5 | H6', waste: 'S7', stock: 'D3' });
        const hint = suggest(game);
        expect(hint.kind).toBe('best');
        expect(hint.left).toBe(1);
        expect(applyCommand(game, hint.command).ok).toBe(true);
    });

    it('これ以上減らせないなら、すすめる手はない', () => {
        const hint = suggest(makeGame({ columns: 'H2', waste: 'S7' }));
        expect(hint).toEqual({ kind: 'dead', command: null, undo: null });
    });

    it('決まらないときは、最初に調べる手を「おすすめ」として返す', () => {
        const hint = suggest(createGame({ seed: 4 }), { maxNodes: 1 });
        expect(hint.kind).toBe('guess');
        expect(hint.command).toBeTruthy();
    });

    it('上がっていれば、何もすすめない', () => {
        const won = makeGame({ columns: 'H6', waste: 'S5' });
        applyCommand(won, { type: 'take', col: 0 });
        expect(suggest(won)).toEqual({ kind: 'none', command: null, undo: null });
    });

    it('手を短い文にする', () => {
        const game = makeGame({ columns: 'H6', waste: 'S5', stock: 'D2' });
        expect(cardText(c('SA'))).toBe('♠A');
        expect(commandText(game, { type: 'take', col: 0 })).toBe('♥6 を取る');
        expect(commandText(game, { type: 'draw' })).toBe('山札をめくる');
    });
});
