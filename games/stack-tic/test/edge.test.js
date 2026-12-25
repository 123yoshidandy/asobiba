import { describe, it, expect } from 'vitest';
import { createState, applyTo, legalCommands, handSizes, topOf } from '../public/js/rules.js';
import Game from '../public/js/game.js';

const players = [{ name: 'a' }, { name: 'b' }];
const P = (size, pt) => ({ type: 'place', size, pt });
const M = (from, to) => ({ type: 'move', from, to });
// 手を作って直接置いた盤。cells は { マス: 下からの駒の並び }
const at = (cells, over = {}, variant = '3') => {
    const state = createState(variant);
    for (const [pt, stack] of Object.entries(cells)) state.cells[pt] = [...stack];
    return { ...state, ...over };
};

describe('置く・動かす', () => {
    it('同じ大きさの駒は2個までで、使い切ると出せない', () => {
        const state = applyTo(at({}, { hand: [[2, 2, 1], [2, 2, 2]] }), P(3, 0));
        expect(state.hand[0]).toEqual([2, 2, 0]);
        expect(handSizes(state, 1)).toEqual([1, 2]);
    });

    it('自分の小さい駒にもかぶせられ、元のマスには戻せない', () => {
        const state = at({ 0: [11], 4: [13] });
        expect(legalCommands(state)).toContainEqual(M(4, 0));
        expect(legalCommands(state).some(c => c.type === 'move' && c.from === c.to)).toBe(false);
        expect(legalCommands(state).some(c => c.from === 0 && c.to === 4)).toBe(false);
    });

    it('かぶせられた駒は、上の駒がどくまで動かせない', () => {
        const state = at({ 0: [11, 22] });
        expect(legalCommands(state).some(c => c.type === 'move')).toBe(false);
    });
});

describe('列の決着', () => {
    it('斜めの列でも勝つ', () => {
        const next = applyTo(at({ 0: [11], 4: [12] }), P(3, 8));
        expect([next.winner, next.reason]).toEqual([1, 'line']);
    });

    it('相手の駒にかぶせて自分の列を作れる', () => {
        const next = applyTo(at({ 0: [11], 1: [12], 2: [21] }), P(3, 2));
        expect(next.winner).toBe(1);
    });

    it('持ち上げて両方の列ができたら、相手の勝ち', () => {
        // 赤の大きい駒(0)をどけると青の上の行が出る。行き先(8)で赤の下の行もそろう
        const state = at({ 0: [21, 13], 1: [21], 2: [22], 6: [11], 7: [12] });
        const next = applyTo(state, M(0, 8));
        expect([next.winner, next.reason]).toEqual([2, 'reveal']);
    });

    it('打てる手がなくなった側は負け', () => {
        // 盤はすべて大きい駒で、列はできていない。青は手持ちがなく、動かせる先もない
        const layout = [13, 23, 13, 13, 23, 23, 23, 13];
        const cells = Object.fromEntries(layout.map((code, pt) => [pt, code ? [code] : []]));
        const state = at(cells, { hand: [[0, 0, 1], [0, 0, 0]] });
        const next = applyTo(state, P(3, 8));
        expect([next.winner, next.reason]).toEqual([1, 'blocked']);
    });
});

describe('4×4（4段の四目）', () => {
    it('手持ちは重なりのいちばん上だけを出せる', () => {
        const state = applyTo(createState('4'), P(4, 0));
        expect(state.hand[0]).toEqual([3, 4, 4]);
        expect(handSizes(state, 1)).toEqual([3, 4]);
    });

    it('相手のあと1つの列でも、自分の駒には手持ちからかぶせない', () => {
        const state = at({ 0: [21], 1: [21], 2: [21], 3: [11] }, {}, '4');
        const covered = legalCommands(state).filter(c => c.type === 'place' && c.pt === 3);
        expect(covered).toEqual([]);
    });

    it('盤の駒は、列に関係なく小さい駒の上へ動かせる', () => {
        const state = at({ 0: [14], 5: [22] }, {}, '4');
        expect(legalCommands(state)).toContainEqual(M(0, 5));
        expect(topOf(applyTo(state, M(0, 5)), 5)).toBe(14);
    });
});

describe('引き分けと勝った席', () => {
    it('同じ局面が3回出たら引き分け', () => {
        const game = new Game(players);
        game.state = at({ 0: [13], 8: [23] });
        for (let i = 0; i < 3 && !game.isOver(); i++) {
            game.applyCommand(0, M(0, 1));
            game.applyCommand(1, M(8, 7));
            game.applyCommand(0, M(1, 0));
            game.applyCommand(1, M(7, 8));
        }
        expect([game.reason, game.winner]).toEqual(['repeat', null]);
    });

    it('先手が席1なら、赤の列は席1の勝ち', () => {
        const game = new Game(players, { firstSeat: 1 });
        game.state = at({ 0: [11], 1: [12] });
        expect(game.applyCommand(1, P(3, 2))).toBe(true);
        expect(game.winner).toBe(1);
    });
});
