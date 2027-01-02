import { describe, it, expect } from 'vitest';
import * as Board from '../public/js/board.js';
import { NEIGHBORS } from '../public/js/map.js';

const ctx = (phase, armies) => ({ view: { phase, turn: 0, owner: NEIGHBORS.map((_, i) => (i === 0 ? 0 : 1)), armies }, can: true, sel: { from: null, to: null }, who: () => '' });
const ones = NEIGHBORS.map(() => 1);

describe('攻撃と移動の案内', () => {
    it('攻められる領地・動かせる兵がなければ、選べと言わない', () => {
        expect(Board.message(ctx('attack', ones))).toBe('攻められる領地はありません。「攻撃終了」を押してください');
        expect(Board.message(ctx('move', ones))).toBe('移動できる兵はありません。「移動せず番を終える」を押してください');
        expect(Board.message(ctx('attack', ones.map((n, i) => (i === 0 ? 3 : n))))).toBe('攻める元の領地を押す');
    });
});
