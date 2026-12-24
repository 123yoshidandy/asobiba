import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { ToriPosition, toriAttacks, toriSquare, SWALLOW, PHOENIX, FALCON, LEFT_QUAIL } from '../public/js/tori.js';
import { pieceOf, makeMove, makeDrop, moveFrom, moveTo, isPromote, SENTE, GOTE } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const players = (level = null) => [0, 1].map(i => ({ name: `P${i}`, isCPU: Boolean(level), cpuLevel: level }));
const at = toriSquare;

// 鵬2枚だけの盤に、駒を足す。pieces は [段, 列, 側, 種類]
function position(pieces = []) {
    const pos = new ToriPosition();
    for (const [row, col, side, type] of [[6, 0, SENTE, PHOENIX], [0, 6, GOTE, PHOENIX], ...pieces]) pos.board[at(row, col)] = pieceOf(side, type);
    pos.refresh();
    return pos;
}

describe('禽将棋', () => {
    it('最初の並びは、片側16枚で、燕が1枚だけ前に出る', () => {
        const pos = ToriPosition.initial();
        for (const side of [SENTE, GOTE]) expect(pos.board.filter(p => p && p >> 4 === side)).toHaveLength(16);
        expect(pos.board[at(3, 4)]).toBe(pieceOf(SENTE, SWALLOW));
        expect(pos.board[at(3, 2)]).toBe(pieceOf(GOTE, SWALLOW));
        expect(ToriPosition.fromSfen(pos.toSfen()).key).toBe(pos.key);
        expect(pos.clone().legalMoves()).toEqual(pos.legalMoves());
    });

    it('左の鶉は、前と右後ろに走り、左後ろに1升', () => {
        const pos = position([[3, 3, SENTE, LEFT_QUAIL]]);
        const to = toriAttacks(pos.board, at(3, 3)).sort((a, b) => a - b);
        expect(to).toEqual([at(0, 3), at(1, 3), at(2, 3), at(4, 2), at(4, 4), at(5, 5), at(6, 6)].sort((a, b) => a - b));
    });

    it('燕と鷹は、奥の2段で必ず成る', () => {
        const pos = position([[2, 1, SENTE, SWALLOW], [2, 4, SENTE, FALCON]]);
        const moves = pos.legalMoves().filter(m => [at(2, 1), at(2, 4)].includes(moveFrom(m)));
        for (const m of moves) expect(isPromote(m)).toBe(moveTo(m) < at(2, 0));
    });

    it('燕は、一番奥と、2枚ある筋には打てない', () => {
        const pos = position([[3, 1, SENTE, SWALLOW], [4, 1, SENTE, SWALLOW], [4, 2, SENTE, SWALLOW]]);
        pos.addHand(SENTE, SWALLOW, 1);
        const drops = pos.legalMoves();
        expect(drops).not.toContain(makeDrop(SWALLOW, at(2, 1)));
        expect(drops).toContain(makeDrop(SWALLOW, at(2, 2)));
        expect(drops).not.toContain(makeDrop(SWALLOW, at(0, 2)));
    });

    it('同じ局面が3回目になったら、同じ手は指せない', () => {
        const game = new Game(players(), { variant: 'tori' });
        // 鵬を斜め前に出して戻す
        const cycle = [[at(6, 3), at(5, 2)], [at(0, 3), at(1, 4)], [at(5, 2), at(6, 3)], [at(1, 4), at(0, 3)]];
        for (let i = 0; i < 8; i++) {
            const [from, to] = cycle[i % 4];
            expect(game.applyCommand(game.current, { type: 'move', from, to })).toBe(true);
        }
        expect(game.pos.legalMoves()).not.toContain(makeMove(...cycle[0]));
        expect(game.isOver()).toBe(false);
        const again = Game.replay(game.players, game.options, game.commands);
        expect(again.pos.legalMoves()).toEqual(game.pos.legalMoves());
    });

    it('ほかの設定とは併用できず、保存からは同じ局面になる', () => {
        expect(() => new Game(players(), { variant: 'tori', fog: true })).toThrow();
        expect(() => new Game(players(), { variant: 'tori', goal: 'check' })).toThrow();
        const game = new Game(players('normal'), { variant: 'tori' });
        for (let i = 0; i < 10; i++) runCpuStep(game);
        expect(Game.replay(game.players, game.options, game.commands).pos.toSfen()).toBe(game.pos.toSfen());
        expect(createGameView(game, 0).variant).toBe('tori');
    });

    it('どの強さの CPU どうしでも、最後まで進む', () => {
        for (const level of ['easy', 'normal']) {
            const game = new Game(players(level), { variant: 'tori' });
            for (let i = 0; i < 1000 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver()).toBe(true);
        }
    });
});
