// 自動の操作：それぞれの火の玉の少し先へ、1発ずつ撃つ
import * as rules from '../public/js/game.js';

export function autoPlay(level, seed, ticks = 200000) {
    const state = rules.createGame({ level, seed });
    const aimed = new Map();
    while (state.phase === 'play' && state.tick < ticks) {
        if (state.tick % 10 === 0) {
            for (const m of state.meteors) {
                if (m.y < 12 || (aimed.get(m.id) ?? -999) > state.tick - 110) continue;
                let t = 0;
                for (let i = 0; i < 4; i++) {
                    const x = m.x + m.vx * t;
                    const y = m.y + m.vy * t;
                    t = Math.sqrt((x - rules.LAUNCHER.x) ** 2 + (y - rules.LAUNCHER.y) ** 2) / rules.SHOT_SPEED + 10;
                }
                if (rules.applyCommand(state, { type: 'fire', x: m.x + m.vx * t, y: m.y + m.vy * t })) aimed.set(m.id, state.tick);
                break;
            }
        }
        rules.step(state);
    }
    return state;
}
