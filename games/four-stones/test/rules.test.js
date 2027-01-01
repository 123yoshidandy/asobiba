import { describe, it, expect } from 'vitest';
import { createState, applyTo, legalCommands, stoneAt, countOf, isDark, boardsOf, hasLegal } from '../public/js/rules.js';

const bits = (...pts) => pts.reduce((m, p) => m | 1 << p, 0);
const state = (black, white) => ({ ...createState(), b: [black, white] });
const UP = 0;
const move = (board, from, dir, dist, board2, from2) => ({ type: 'move', board, from, dir, dist, board2, from2 });

describe('Shobuの決まり', () => {
    it('どの盤も4つずつで始まり、合法手は自分の側の盤と、色の違う盤の組', () => {
        const start = createState();
        for (const side of start.b) expect(side.map(countOf)).toEqual([4, 4, 4, 4]);
        const list = legalCommands(start);
        expect(list.length).toBeGreaterThan(0);
        for (const c of list) {
            expect(boardsOf(1)).toContain(c.board);
            expect(isDark(c.board2)).not.toBe(isDark(c.board));
        }
    });

    it('1つ目の動きでは押せない', () => {
        const s = state([0, 0, bits(13), bits(13)], [bits(0), bits(0), bits(9), bits(0)]);
        expect(legalCommands(s).some(c => c.board === 2 && c.dir === UP)).toBe(false);
    });

    it('2つ目の動きで、相手の石を1つ押す。盤の外に出たら取り除き、1つの盤が空なら勝ち', () => {
        const s = state([0, 0, bits(13), bits(5)], [bits(0), bits(0), bits(0), bits(1)]);
        const next = applyTo(s, move(2, 13, UP, 1, 3, 5));
        expect(stoneAt(next, 3, 1)).toBe(1);
        expect(next.winner).toBe(1);
        expect(next.reason).toBe('wipe');
    });

    it('押した先が空きなら、石はそこへ移る', () => {
        const s = state([0, 0, bits(13), bits(13)], [bits(0), bits(0), bits(0), bits(9)]);
        const next = applyTo(s, move(2, 13, UP, 1, 3, 13));
        expect(stoneAt(next, 3, 9)).toBe(1);
        expect(stoneAt(next, 3, 5)).toBe(2);
    });

    it('2つ並びと自分の石は押せない', () => {
        const two = state([0, 0, bits(13), bits(13)], [bits(0), bits(0), bits(0), bits(9, 5)]);
        expect(legalCommands(two).some(c => c.board2 === 3 && c.dir === UP)).toBe(false);
        const own = state([0, 0, bits(13), bits(13, 9)], [bits(0), bits(0), bits(0), bits(0)]);
        expect(legalCommands(own).some(c => c.board === 2 && c.board2 === 3 && c.from2 === 13 && c.dir === UP)).toBe(false);
    });
});

describe('打てる手があるか', () => {
    it('hasLegal は、合法手が1つでもあるときだけ true', () => {
        let now = createState();
        for (let i = 0; i < 60 && !now.winner; i++) {
            const list = legalCommands(now);
            for (const c of list) {
                const next = applyTo(now, c);
                expect(hasLegal(next)).toBe(legalCommands(next).length > 0);
            }
            now = applyTo(now, list[(i * 7) % list.length]);
        }
    });
});
