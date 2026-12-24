// 自動の操作：板が引き切る少し前に、横の位置を順に変えて落とす
import * as rules from '../public/js/game.js';

export function autoPlay(level, seed, ticks = 100000) {
    const state = rules.createGame({ level, seed });
    let i = 0;
    while (state.phase === 'play' && state.tick < ticks) {
        const phase = state.tick % rules.PUSHER.period;
        if (phase > 150 || phase < 30) {
            if (rules.applyCommand(state, { type: 'drop', x: 20 + (i * 23) % 61 })) i++;
        }
        rules.step(state);
    }
    return state;
}
