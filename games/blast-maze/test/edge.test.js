import { describe, it, expect } from 'vitest';
import {
    createGame, step, applyCommand, blastCells, outcomeOf, cellOf, nextShrink, FUSE, FLAME, EMPTY, SOFT, SOLID, SHRINK_AT
} from '../public/js/game.js';

// こわれる壁をすべて除いた、人だけの盤
function field(count = 2) {
    const state = createGame({ seed: 4, players: Array.from({ length: count }, (_, i) => ({ name: `p${i}`, isCPU: false })) });
    state.grid = state.grid.map(g => (g === SOFT ? EMPTY : g));
    state.hidden = {};
    return state;
}
const run = (state, ticks) => { for (let i = 0; i < ticks; i++) step(state); return state; };
const bomb = (x, y, range = 2, owner = 0, fuse = FUSE) => ({ cell: cellOf(x, y), owner, fuse, range });
const cells = (state, b) => blastCells(state, b).sort((a, c) => a - c);

describe('爆風の届き方', () => {
    it('角の爆弾は、盤の外や反対の端へ回り込まない', () => {
        const state = field();
        expect(cells(state, bomb(10, 0))).toEqual([cellOf(8, 0), cellOf(9, 0), cellOf(10, 0), cellOf(10, 1), cellOf(10, 2)]);
    });

    it('柱で止まり、こわれる壁はそのマスまでで止まる', () => {
        const state = field();
        state.grid[cellOf(1, 2)] = SOFT;
        // (1,0) の下は柱。(0,2) の右は、こわれる壁の手前から1枚目まで
        expect(cells(state, bomb(1, 0))).not.toContain(cellOf(1, 1));
        expect(cells(state, bomb(0, 2))).toContain(cellOf(1, 2));
        expect(cells(state, bomb(0, 2))).not.toContain(cellOf(2, 2));
        expect(state.grid[cellOf(1, 1)]).toBe(SOLID);
    });

    it('連鎖した爆弾の爆風も、同じ刻みに壊れる壁の先へは届かない', () => {
        const state = field();
        state.grid[cellOf(3, 0)] = SOFT;
        state.bombs = [bomb(0, 0, 2, 0, 1), bomb(2, 0, 4, 1)];
        state.players[0].cell = cellOf(0, 6);
        run(state, 1);
        expect(state.bombs).toEqual([]);
        expect(state.grid[cellOf(3, 0)]).toBe(EMPTY);
        expect(state.flames.map(f => f.cell)).not.toContain(cellOf(4, 0));
    });

    it('爆風は残っている間、あとから入った人も倒す', () => {
        const state = field();
        state.players[0].cell = cellOf(0, 3);
        state.bombs = [bomb(0, 0, 2, 0, 1)];
        run(state, FLAME - 15);
        expect(state.players[0].alive).toBe(true);
        applyCommand(state, { type: 'move', seat: 0, dir: 1 });
        run(state, 10);
        expect(state.players[0].alive).toBe(false);
    });
});

describe('爆弾と道具', () => {
    it('置ける数の分だけ置け、爆発すると次を置ける', () => {
        const state = field();
        expect(applyCommand(state, { type: 'bomb', seat: 0 })).toBe(true);
        state.players[0].cell = cellOf(0, 6);
        expect(applyCommand(state, { type: 'bomb', seat: 0 })).toBe(false);
        run(state, FUSE);
        expect(applyCommand(state, { type: 'bomb', seat: 0 })).toBe(true);
    });

    it('爆弾のマスへは歩いて入れない', () => {
        const state = field();
        state.bombs = [bomb(1, 0, 1, 1)];
        applyCommand(state, { type: 'move', seat: 0, dir: 2 });
        run(state, 20);
        expect(state.players[0].cell).toBe(cellOf(0, 0));
    });

    it('道具は上限まで増え、爆風で燃える', () => {
        const state = field();
        state.players[0].range = 6;
        state.items[cellOf(0, 0)] = 'fire';
        state.items[cellOf(5, 0)] = 'speed';
        state.bombs = [bomb(6, 0, 1, 1, 1)];
        run(state, 1);
        expect(state.players[0].range).toBe(6);
        expect(state.items).toEqual({});
    });
});

describe('決着', () => {
    it('同じ刻みに全員が倒れたら引き分け', () => {
        const state = field();
        state.players[1].cell = cellOf(1, 0);
        state.bombs = [bomb(0, 0, 2, 0, 1)];
        run(state, 1);
        expect(state.winner).toBe(-1);
        expect(outcomeOf(state)).toEqual({ won: false, draw: true, score: 0 });
    });

    it('1人で遊ぶときは、CPU が2人残っていても、自分が倒れたら終わる', () => {
        const state = createGame({ seed: 4, foes: 2 });
        state.players[0].cell = cellOf(0, 6);
        state.bombs = [bomb(0, 6, 1, 0, 1)];
        step(state);
        expect(state.phase).toBe('over');
        expect(outcomeOf(state).won).toBe(false);
        expect(state.winner).toBeGreaterThan(0);
    });

    it('迫る壁は、立っている人を倒し、置いてあった爆弾を消す', () => {
        const state = field();
        const first = nextShrink(state);
        expect(first).toEqual({ cell: cellOf(0, 0), frame: SHRINK_AT });
        state.bombs = [bomb(0, 0, 2, 1)];
        state.frame = SHRINK_AT - 1;
        step(state);
        expect(state.grid[first.cell]).toBe(SOLID);
        expect(state.bombs).toEqual([]);
        expect(state.flames).toEqual([]);
        expect(state.winner).toBe(1);
    });

    it('終わったあとと、CPU の席の操作は受け付けない', () => {
        const solo = createGame({ seed: 4, foes: 1 });
        expect(applyCommand(solo, { type: 'bomb', seat: 1 })).toBe(false);
        solo.phase = 'over';
        expect(applyCommand(solo, { type: 'bomb', seat: 0 })).toBe(false);
    });
});
