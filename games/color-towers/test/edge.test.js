import { describe, it, expect } from 'vitest';
import { createState, applyTo, legalCommands, pieceFor, BOARD, pushOf } from '../public/js/rules.js';
import Game from '../public/js/game.js';

// 塔を [マス, 色番号, 塔の色] で置いた盤。sumo は [色番号, 塔の色] の一覧
const board = (pieces, { sumo = [], ...over } = {}) => {
    const state = { ...createState(over.match ?? 1), board: Array(64).fill(0), ...over };
    for (const [at, color, tint] of pieces) state.board[at] = pieceFor(color, tint);
    for (const [color, tint] of sumo) state.sumo[pieceFor(color, tint)] = true;
    return state;
};
const targets = (state) => legalCommands(state).filter(c => c.type === 'move').map(c => c.to).sort((a, b) => a - b);

describe('進める先', () => {
    it('左の端の塔は、斜め左へ回り込まず、まっすぐと斜め右だけに進む', () => {
        const state = board([[56, 1, 0]], { color: 0 });
        expect(targets(state)).toEqual([0, 7, 8, 14, 16, 21, 24, 28, 32, 35, 40, 42, 48, 49]);
    });

    it('駒のあるマスで止まり、その先へは飛び越えない', () => {
        const state = board([[56, 1, 0], [40, 2, 1], [42, 1, 1]], { color: 0 });
        expect(targets(state)).toEqual([48, 49]);
    });

    it('動けない塔はそのまま、立っているマスの色で番が戻る', () => {
        // 黒が動かした先の色の白の塔は、前の3マスがふさがっている
        const tint = BOARD[32];
        const state = board([[40, 1, 0], [9, 2, tint], [16, 1, 3], [17, 1, 4], [18, 1, 5], [63, 1, BOARD[9]]], { color: 0 });
        const after = applyTo(state, { type: 'move', color: 0, to: 32 });
        expect(after.passes).toEqual([{ by: 2, color: tint }]);
        expect(after.turn).toBe(1);
        expect(after.color).toBe(BOARD[9]);
        expect(after.winner).toBe(0);
    });
});

describe('押せる塔', () => {
    it('一度に進めるのは5マスまで', () => {
        const state = board([[59, 1, 0]], { color: 0, match: 3, sumo: [[1, 0]] });
        expect(targets(state).filter(to => to % 8 === 3)).toEqual([19, 27, 35, 43, 51]);
    });

    it('ゴールまで6マスあると、空いていても届かない', () => {
        const state = board([[48, 1, 0]], { color: 0, match: 3, sumo: [[1, 0]] });
        expect(targets(state).every(to => to >= 8)).toBe(true);
    });

    it('相手の押せる塔・味方の塔・後ろがふさがった塔は押せない', () => {
        const base = [[40, 1, 0], [32, 2, 1]];
        expect(pushOf(board(base, { match: 3, sumo: [[1, 0], [2, 1]] }), 0)).toBe(null);
        expect(pushOf(board([...base, [24, 2, 2]], { match: 3, sumo: [[1, 0]] }), 0)).toBe(null);
        expect(pushOf(board([[40, 1, 0], [32, 1, 1]], { match: 3, sumo: [[1, 0]] }), 0)).toBe(null);
    });

    it('斜め前の塔と、盤の外へ出る塔は押せない', () => {
        expect(pushOf(board([[40, 1, 0], [33, 2, 1]], { match: 3, sumo: [[1, 0]] }), 0)).toBe(null);
        expect(pushOf(board([[8, 1, 0], [0, 2, 1]], { match: 3, sumo: [[1, 0]] }), 0)).toBe(null);
    });

    it('白は下へ押し、押された塔のマスの色の塔を白が続けて動かす', () => {
        const state = board([[16, 2, 0], [24, 1, 1], [1, 2, BOARD[32]]], { turn: 2, color: 0, match: 3, sumo: [[2, 0]] });
        const after = applyTo(state, { type: 'push', color: 0 });
        expect(after.board[32]).toBe(pieceFor(1, 1));
        expect(after.board[24]).toBe(pieceFor(2, 0));
        expect(after.turn).toBe(2);
        expect(after.color).toBe(BOARD[32]);
    });

    it('押せる塔のゴールは2点で、3点先取が決まる', () => {
        const state = board([[8, 1, 0]], { color: 0, match: 3, score: [1, 0], sumo: [[1, 0]] });
        const after = applyTo(state, { type: 'move', color: 0, to: 0 });
        expect(after.score).toEqual([3, 0]);
        expect(after.over).toBe(true);
    });
});

describe('勝負の区切り', () => {
    const stuck = () => {
        const tint = BOARD[32];
        return board([[40, 1, 0], [0, 2, tint], [8, 1, 1], [9, 1, 2], [24, 2, (tint + 1) % 8], [25, 2, (tint + 2) % 8]], { color: 0, match: 3 });
    };

    it('3点先取の手詰まりは、動かしていない側に1点が入り、次の局へ進む', () => {
        const after = applyTo(stuck(), { type: 'move', color: 0, to: 32 });
        expect(after.score).toEqual([0, 1]);
        expect(after.over).toBe(false);
        expect(legalCommands(after)).toEqual([{ type: 'next' }]);
        const next = applyTo(after, { type: 'next' });
        expect(next.turn).toBe(1);
        expect(next.color).toBe(null);
        expect(next.board).toEqual(createState().board);
        expect(next.score).toEqual([0, 1]);
    });

    it('先手が席1でも、勝った色の席が勝者になる', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { firstSeat: 1 });
        game.state = board([[8, 1, 0]], { color: 0 });
        expect(game.current).toBe(1);
        expect(game.applyCommand(1, { type: 'move', color: 0, to: 0 })).toBe(true);
        expect(game.winner).toBe(1);
        expect(game.applyCommand(0, { type: 'next' })).toBe(false);
    });
});
