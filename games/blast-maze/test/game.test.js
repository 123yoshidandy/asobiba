import { test, expect } from 'vitest';
import { createGame, step, applyCommand, replay, restore, cellOf, FUSE, EMPTY, SOFT, SHRINK_AT } from '../public/js/game.js';

// 左上を空けた盤
function open() {
    const state = createGame({ seed: 4, foes: 1 });
    state.players[1].isCPU = false;
    for (const [x, y] of [[0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [0, 2]]) state.grid[cellOf(x, y)] = EMPTY;
    return state;
}

test('爆弾は爆風で壁を壊し、置いた人も倒れる', () => {
    const state = open();
    state.grid[cellOf(2, 0)] = SOFT;
    expect(applyCommand(state, { type: 'bomb', seat: 0 })).toBe(true);
    expect(applyCommand(state, { type: 'bomb', seat: 0 })).toBe(false);
    for (let i = 0; i < FUSE; i++) step(state);
    expect(state.grid[cellOf(2, 0)]).toBe(EMPTY);
    expect(state.players[0].alive).toBe(false);
    expect(state.phase).toBe('over');
    expect(state.winner).toBe(1);
});

test('短く押しても1マス歩く', () => {
    const state = open();
    applyCommand(state, { type: 'move', seat: 0, dir: 2 });
    applyCommand(state, { type: 'move', seat: 0, dir: 0 });
    for (let i = 0; i < 40; i++) step(state);
    expect(state.players[0].cell).toBe(cellOf(1, 0));
});

test('どの強さの CPU 同士でも、盤が狭くなって必ず決着し、同じ seed は同じ試合になる', () => {
    for (const level of ['easy', 'normal', 'strong']) {
        const make = () => createGame({ seed: 9, players: [0, 1, 2, 3].map(i => ({ name: `c${i}`, isCPU: true, level })) });
        const a = make();
        const b = make();
        while (a.phase === 'play' && a.frame < SHRINK_AT * 3) step(a);
        while (b.phase === 'play' && b.frame < SHRINK_AT * 3) step(b);
        expect(a.phase).toBe('over');
        expect(b).toEqual(a);
    }
});

test('操作の記録から再現でき、途中の保存を読み直せる', () => {
    const state = createGame({ seed: 21, foes: 3, level: 'normal' });
    applyCommand(state, { type: 'move', seat: 0, dir: 3 });
    for (let i = 0; i < 100; i++) step(state);
    applyCommand(state, { type: 'bomb', seat: 0 });
    applyCommand(state, { type: 'move', seat: 0, dir: 1 });
    for (let i = 0; i < 100; i++) step(state);
    expect(replay(state, state.log, state.frame)).toEqual(state);
    if (state.phase === 'play') expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(restore({ version: 1, phase: 'play' })).toBeNull();
});
