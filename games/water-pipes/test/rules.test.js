import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/water-pipes/index.js';

// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('水道管つなぎの決まり', () => {
    const puzzle = { width: 3, height: 1, source: 0, tiles: [2, 10, 8] };
    const check = (cells) => type.check(puzzle, { cells });

    it('漏れなく全部に水が届けば解け、1本向きが違うと解けていない', () => {
        expect(check([0, 0, 0])).toEqual({ solved: true, errors: [] });
        // まっすぐの管は、半回転しても同じ形
        expect(check([0, 2, 0]).solved).toBe(true);
        expect(check([0, 1, 0])).toEqual({ solved: false, errors: [0] });
        expect(check([0, 0, 1]).solved).toBe(false);
    });

    it('漏れがなくても、水の届かない管があれば解けていない', () => {
        const split = { width: 4, height: 1, source: 0, tiles: [2, 8, 2, 8] };
        expect(type.check(split, { cells: [0, 0, 0, 0] })).toEqual({ solved: false, errors: [] });
    });

    it('4回まわすと、元の向きに戻る', () => {
        let state = { cells: [0, 0, 0] };
        for (let i = 0; i < 4; i++) state = type.applyInput(puzzle, state, { type: 'rotate', cell: 1 });
        expect(state.cells).toEqual([0, 0, 0]);
    });
});
