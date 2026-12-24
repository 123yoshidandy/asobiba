import { createGame, applyCommand, step } from '../public/js/game.js';

// 決まった動きで frames 刻み進める（左右に往復しながら、少し上下する）
export function play(state, frames, emit) {
    for (let i = 0; i < frames && state.phase === 'play'; i++) {
        applyCommand(state, { type: 'move', dx: Math.sin(state.frame / 40) * 3.3, dy: Math.cos(state.frame / 90) });
        step(state, emit);
    }
    return state;
}

// 当たらないようにして最後まで進め、親玉は自機の弾で落とす
export function playThrough(seed, level = 'normal') {
    const state = createGame(seed, level);
    const events = [];
    for (let i = 0; i < 60 * 600 && state.phase === 'play'; i++) {
        state.player.inv = 2;
        state.player.power = 3;
        const target = state.boss ?? state.enemies[0];
        if (target) applyCommand(state, { type: 'move', dx: Math.max(-5, Math.min(5, target.x - state.player.x)), dy: 0 });
        step(state, (event) => events.push(event.type));
    }
    return { state, events };
}
