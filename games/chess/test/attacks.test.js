import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView, attacksFrom } from '../public/js/game-view.js';

const names = squares => squares.map(i => 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8))).sort();
const index = name => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);

describe('駒の利き', () => {
    const view = createGameView(new Game([{ name: 'a' }, { name: 'b' }]), 0);

    it('跳ぶ駒・ポーンの斜め・走る駒は最初の駒まで', () => {
        expect(names(attacksFrom(view.board, index('b1')))).toEqual(['a3', 'c3', 'd2']);
        expect(names(attacksFrom(view.board, index('e7')))).toEqual(['d6', 'f6']);
        expect(names(attacksFrom(view.board, index('d1')))).toEqual(['c1', 'c2', 'd2', 'e1', 'e2']);
        expect(attacksFrom(view.board, index('e4'))).toEqual([]);
    });

    it('最初の局面は、1回目', () => {
        expect(view.repetition).toBe(1);
    });
});
