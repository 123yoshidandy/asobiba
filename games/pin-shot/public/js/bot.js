/**
 * 試験用の自動の打ち手（画面では使わない）：すべての向きを試して、的がいちばん多く消える向きを撃つ
 */

import { AIM_MAX, createGame, applyCommand, runShot, targetsLeft } from './game.js';

const copy = (state) => ({ ...state, pegs: state.pegs.slice(), log: [] });

export function bestAim(state, stride = 1) {
    const before = targetsLeft(state);
    let best = null;
    for (let aim = -AIM_MAX; aim <= AIM_MAX; aim += stride) {
        const next = copy(state);
        applyCommand(next, { type: 'shoot', aim });
        runShot(next);
        const value = next.phase === 'clear' ? 1e9 : (before - targetsLeft(next)) * 100 + (state.pegs.length - next.pegs.length) + (next.balls - state.balls + 1) * 50;
        if (!best || value > best.value) best = { aim, value };
    }
    return best.aim;
}

// pick：撃つ向きの決め方。戻り値：{ state, shots }
export function playStage(stage, level, pick = bestAim) {
    const state = createGame(stage, level);
    const shots = [];
    while (state.phase === 'play') {
        const aim = pick(state);
        shots.push(aim);
        applyCommand(state, { type: 'shoot', aim });
        runShot(state);
    }
    return { state, shots };
}
