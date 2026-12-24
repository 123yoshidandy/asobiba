// 自動の操縦（テストと、目標に届くかの確かめ用）
import { createGame, step, applyCommand, windAt, ringAt, FOLDS } from '../public/js/game.js';

export function decide(state) {
    const fold = FOLDS[state.fold];
    const wind = windAt(state, state.x);
    const ring = ringAt(state, state.ring);
    let want = fold.trim;
    const ahead = ring.x - state.x;
    if (ahead < 18) want = Math.max(-0.35, Math.min(0.35, (ring.h - state.h) / Math.max(4, ahead)));
    if (wind.up > 0 && state.v > fold.stall + 2) want = 0.35;
    if (wind.up < 0 || wind.along < 0) want = -0.16;
    if (state.v < fold.stall + 1) want = -0.25;
    if (state.h < 2.5 && state.v > fold.stall + 1) want = 0.2;
    return want - state.g > 0.05 ? 1 : want - state.g < -0.05 ? 2 : 0;
}

export function fly(level, fold, { seed = 1, every = 2, delay = 0, power = 800, angle = 20, pilot = decide } = {}) {
    const state = createGame({ level, fold, seed });
    applyCommand(state, { type: 'throw', power, angle });
    const queue = [];
    while (state.phase === 'play' && state.frame < 60 * 600) {
        if (state.frame % every === 0) queue.push([state.frame + delay, pilot(state)]);
        while (queue.length && queue[0][0] <= state.frame) applyCommand(state, { type: 'input', bits: queue.shift()[1] });
        step(state);
    }
    return state;
}
