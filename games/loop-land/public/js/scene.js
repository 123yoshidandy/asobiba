/**
 * タイトルと遊び方の絵に使う局面
 */

import { createGame, cellOf, CELLS } from './game.js';

// 何もない盤に、指定した人だけを置く
function blank() {
    const state = createGame({ seed: 1 });
    state.owner.fill(0, 0, CELLS);
    for (const p of state.players) Object.assign(p, { alive: false, trail: [], area: 0 });
    return state;
}

function land(state, seat, x0, y0, x1, y1) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) state.owner[cellOf(x, y)] = seat + 1;
}

function line(state, seat, cells) {
    for (const [x, y] of cells) {
        state.trail[cellOf(x, y)] = seat + 1;
        state.players[seat].trail.push(cellOf(x, y));
    }
}

function head(state, seat, x, y, dir) {
    Object.assign(state.players[seat], { alive: true, x, y, px: x, py: y, dir });
}

// タイトルの絵：自分の陣地から線を引いて戻るところと、相手の陣地
export function titleState() {
    const state = blank();
    land(state, 0, 24, 29, 29, 34);
    line(state, 0, [[30, 30], [31, 30], [32, 30], [33, 30], [34, 30], [34, 31], [34, 32], [34, 33], [33, 33], [32, 33]]);
    head(state, 0, 32, 33, 4);
    land(state, 1, 37, 27, 41, 31);
    line(state, 1, [[36, 29], [36, 28]]);
    head(state, 1, 36, 28, 1);
    land(state, 2, 24, 24, 28, 27);
    head(state, 2, 27, 27, 2);
    return state;
}
