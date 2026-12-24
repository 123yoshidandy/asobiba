/**
 * 面が消し切れることを確かめる、簡単な自動の打ち手（DOM に触れない。乱数は使わない）
 * 向きを端から試し、いま撃つ玉と次の玉（入れ替え）の両方から、いちばん得をする1発を選ぶ
 */

import { applyCommand, bubbleCount, groupAt, lowestY, MAX_A, neighbors, colorAt } from '../public/js/game.js';

const copy = (state) => ({ ...state, rows: state.rows.map(row => row.slice()), queue: state.queue.slice(), log: [] });

function value(before, after, event) {
    if (after.over === 'win') return 1e9;
    if (after.over === 'lose') return -1e9;
    const removed = event.popped.length + event.dropped.length;
    if (removed) return 1000 + event.popped.length * 10 + event.dropped.length * 30 - event.cell.r;
    // 消えないときは、同じ色のそばに置き、下に伸ばさない
    const { r, c } = event.cell;
    const mates = groupAt(after, r, c).length;
    const around = neighbors(after, r, c).filter(([nr, nc]) => colorAt(after, nr, nc) >= 0).length;
    return mates * 40 + around - r * 12 - (lowestY(after) - lowestY(before));
}

export function bestShot(state, step = 140) {
    let best = null;
    const swaps = state.queue[0] === state.queue[1] ? [false] : [false, true];
    for (const swap of swaps) {
        for (let a = -MAX_A + 50; a <= MAX_A; a += step) {
            const next = copy(state);
            if (swap) applyCommand(next, { type: 'swap' });
            const event = applyCommand(next, { type: 'shoot', a });
            const score = value(state, next, event) - (swap ? 1 : 0);
            if (!best || score > best.score) best = { a, swap, score };
        }
    }
    return best;
}

// 打ち切るまで撃つ。返り値：{ won, shots, log }
export function solve(state, limit = 160) {
    let shots = 0;
    while (!state.over && shots < limit && bubbleCount(state)) {
        const shot = bestShot(state);
        if (shot.swap) applyCommand(state, { type: 'swap' });
        applyCommand(state, { type: 'shoot', a: shot.a });
        shots++;
    }
    return { won: state.over === 'win', shots, log: state.log };
}
