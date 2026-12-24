// 自動の操作：今の跳びで届くいちばん高い足場へ寄せる
import * as rules from '../public/js/game.js';

export function autoPlay(level, seed, meters) {
    const state = rules.createGame({ level, seed });
    rules.applyCommand(state, { type: 'move', dx: 0 });
    while (state.phase === 'play' && state.score < meters && state.tick < 200000) {
        const apex = state.y + (state.vy > 0 ? state.vy * state.vy / (2 * rules.GRAVITY) : 0);
        let aim = null;
        for (const p of state.platforms) if (!p.broken && p.y <= apex - 1 && (!aim || p.y > aim.y)) aim = p;
        if (aim) {
            const dx = rules.wrapDelta(rules.platformX(aim, state.tick) - state.target);
            if (Math.abs(dx) > 1) rules.applyCommand(state, { type: 'move', dx });
        }
        rules.step(state);
    }
    return state;
}
