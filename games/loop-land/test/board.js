// テスト用：何もない盤に、人を好きな場所に置く
import { createGame, step, applyCommand, cellOf, CELLS, SEATS, MOVE_TICKS } from '../public/js/game.js';

export function emptyGame(mode = 'timed') {
    const state = createGame({ seed: 1, mode, players: Array.from({ length: SEATS }, () => ({ isCPU: false })) });
    state.owner.fill(0, 0, CELLS);
    // wait が -1 の人は出直さない
    for (const p of state.players) Object.assign(p, { alive: false, wait: -1, area: 0, best: 0 });
    return state;
}

export function land(state, seat, x0, y0, x1, y1) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) state.owner[cellOf(x, y)] = seat + 1;
    state.players[seat].area = state.owner.filter(o => o === seat + 1).length;
}

export function put(state, seat, x, y, dir) {
    Object.assign(state.players[seat], { alive: true, wait: 0, x, y, px: x, py: y, dir, queue: [], trail: [] });
}

export function line(state, seat, cells) {
    for (const [x, y] of cells) {
        state.trail[cellOf(x, y)] = seat + 1;
        state.players[seat].trail.push(cellOf(x, y));
    }
}

export function beats(state, n = 1) {
    const events = [];
    for (let i = 0; i < n * MOVE_TICKS; i++) step(state, (e) => events.push(e));
    return events;
}

export const turn = (state, seat, dir) => applyCommand(state, { type: 'turn', seat, dir });
