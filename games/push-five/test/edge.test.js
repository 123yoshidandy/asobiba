import { describe, it, expect } from 'vitest';
import { createState, applyTo, legalCommands } from '../public/js/rules.js';
import Game from '../public/js/game.js';

const players = [{ name: 'a' }, { name: 'b' }];
// 5行の文字列で盤を作る（.：無印、o：◯、x：✕）
const at = (rows, turn = 1) => ({ ...createState(), cells: [...rows.join('')].map(ch => '.ox'.indexOf(ch)), turn });
const rows = (state) => [0, 1, 2, 3, 4].map(y => state.cells.slice(y * 5, y * 5 + 5).map(v => '.ox'[v]).join(''));

describe('押し込み', () => {
    it('列の下の端から抜いて上へ押し込むと、列だけが1つ下がる', () => {
        const next = applyTo(at(['x....', 'o....', '.....', '.....', '.....']), { from: 20, to: 0 });
        expect(rows(next)).toEqual(['o....', 'x....', 'o....', '.....', '.....']);
        expect(next.turn).toBe(2);
    });

    it('辺の真ん中からは、向かいの端と行の両端へ押し込める', () => {
        const tos = legalCommands(createState()).filter(c => c.from === 10).map(c => c.to).sort((a, b) => a - b);
        expect(tos).toEqual([0, 14, 20]);
    });

    it('自分の印を抜き直しても、印の数は増えない', () => {
        const next = applyTo(at(['o....', '.....', '.....', '.....', '.....']), { from: 0, to: 4 });
        expect(next.cells.filter(v => v === 1)).toHaveLength(1);
        expect(rows(next)[0]).toBe('....o');
    });
});

describe('決着', () => {
    it('斜めの5つでも勝つ', () => {
        const state = at(['o....', '.o...', '..o..', '...o.', '.....']);
        const next = applyTo(state, { from: 20, to: 24 });
        expect([next.winner, next.reason]).toEqual([1, 'line']);
    });

    it('相手の5つだけができる手は、相手の勝ち', () => {
        // 1行目の右端（無印）を抜いて左から入れると、✕ が右へ寄り、右の列は ✕ がそろう
        const state = at(['xxxx.', '....x', '....x', '....x', '....x']);
        const next = applyTo(state, { from: 4, to: 0 });
        expect([next.winner, next.reason]).toEqual([2, 'gift']);
    });

    it('決着のあとは、打てる手がない', () => {
        const next = applyTo(at(['oooo.', '.....', '.....', '.....', '.....']), { from: 24, to: 4 });
        expect(next.winner).toBe(1);
        expect(legalCommands(next)).toEqual([]);
    });

    it('行を押して、内側の駒を含む縦の5つを作れる', () => {
        // 3行目を右へ押すと、◯ が真ん中の列に入って縦にそろう
        const state = at(['..o..', '..o..', '.o...', '..o..', '..o..']);
        const next = applyTo(state, { from: 14, to: 10 });
        expect(rows(next)[2]).toBe('o.o..');
        expect([next.winner, next.reason]).toEqual([1, 'line']);
    });
});

describe('引き分けと勝った席', () => {
    it('同じ局面が3回出たら引き分け', () => {
        const game = new Game(players);
        game.state = at(['o...x', '.....', '.....', '.....', '.....']);
        for (let i = 0; i < 6 && !game.isOver(); i++) {
            game.applyCommand(0, { type: 'push', from: 0, to: 20 });
            game.applyCommand(1, { type: 'push', from: 4, to: 24 });
            game.applyCommand(0, { type: 'push', from: 20, to: 0 });
            game.applyCommand(1, { type: 'push', from: 24, to: 4 });
        }
        expect([game.reason, game.winner]).toEqual(['repeat', null]);
    });

    it('手番が200番になったら引き分け', () => {
        const game = new Game(players);
        game.turns = 199;
        expect(game.applyCommand(0, { type: 'push', from: 0, to: 4 })).toBe(true);
        expect([game.reason, game.winner]).toEqual(['limit', null]);
    });

    it('先手が席1なら、◯の5つは席1の勝ち', () => {
        const game = new Game(players, { firstSeat: 1 });
        game.state = at(['oooo.', '.....', '.....', '.....', '.....']);
        expect(game.applyCommand(1, { type: 'push', from: 24, to: 4 })).toBe(true);
        expect(game.winner).toBe(1);
    });
});
