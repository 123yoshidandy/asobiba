// 自動の操縦（テストと、面が解けるかの確かめ用）。every：判断の間隔（刻み）
import { createGame, step, applyCommand, groundAt, padY, windAt, STAGES, RULES, THRUST } from '../public/js/game.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function pilot() {
    let duty = 0;
    return (state) => {
        const stage = STAGES[state.stage];
        const rule = RULES[state.level];
        const [left, right] = stage.pad;
        const dx = (left + right) / 2 - state.x;
        const over = Math.abs(dx) < (right - left) / 2 - 10;
        // 今いる所と着陸場所の間の、いちばん高い所より上を進む
        let top = padY(state.stage);
        for (let x = Math.min(state.x, state.x + dx) - 14; x <= Math.max(state.x, state.x + dx) + 14; x += 4) top = Math.min(top, groundAt(state.stage, x));
        const height = padY(state.stage) - state.y - 11;
        let vx = clamp(dx * 0.35, -34, 34);
        let vy = clamp((top - 55 - state.y) * 0.5, -30, 30);
        if (over && Math.abs(state.vx) < rule.side * 1.5) {
            vx = clamp(dx * 0.5, -rule.side * 0.6, rule.side * 0.6);
            vy = clamp(height * 0.35, rule.down * 0.55, 40);
        }
        const ax = (vx - state.vx) * 1.3 - windAt(state);
        const up = stage.g + (state.vy - vy) * 2;
        const low = height < 14 && over;
        const tilt = (low ? rule.tilt * 0.6 : 35) * Math.PI / 180;
        const want = clamp(Math.atan2(ax, Math.max(up, stage.g * 0.6)), -tilt, tilt);
        duty = clamp(duty + Math.hypot(Math.max(0, up), up > 0 ? ax : 0) / (stage.g * THRUST), 0, 1.5);
        let bits = want - state.a > 0.04 ? 2 : want - state.a < -0.04 ? 1 : 0;
        if (duty >= 1) {
            bits |= 4;
            duty -= 1;
        }
        return bits;
    };
}

// every 刻みごとに判断し、delay 刻み遅れて指が動く
export function fly(level, stage, { seed = 1, every = 2, delay = 0, limit = 60 * 90 } = {}) {
    const state = createGame({ level, stage, seed });
    const decide = pilot();
    const queue = [];
    applyCommand(state, { type: 'input', bits: 4 });
    while (state.phase === 'play' && state.frame < limit) {
        if (state.frame % every === 0) queue.push([state.frame + delay, decide(state)]);
        while (queue.length && queue[0][0] <= state.frame) applyCommand(state, { type: 'input', bits: queue.shift()[1] });
        step(state);
    }
    return state;
}
