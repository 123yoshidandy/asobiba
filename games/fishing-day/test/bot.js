/**
 * 自動の打ち手。合わせるまでと、張りを見てから指を動かすまでに遅れがある
 * react：遅れ（秒） / high・low：ゆるめる・巻くに切り替える張り
 */
import { FPS, createGame, step, applyCommand } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

export function play({ level, seed, react = 0.3, high = 76, low = 34, botSeed = 1 }) {
    const state = createGame({ level, seed });
    const rand = createRandom(botSeed);
    const delay = () => Math.round(react * (0.6 + rand() * 0.8) * FPS);
    let hookAt = null;
    let plan = null;
    for (let i = 0; i < FPS * 1200 && state.phase === 'play'; i++) {
        if (state.step === 'aim') applyCommand(state, { type: 'cast', spot: Math.floor(rand() * 5) });
        else if (state.step === 'result') applyCommand(state, { type: 'next' });
        else {
            if (state.step === 'bite') {
                hookAt ??= state.frame + delay();
                if (state.frame >= hookAt) { applyCommand(state, { type: 'hook' }); hookAt = null; plan = null; }
            } else if (state.step === 'fight') {
                const want = state.tension > high ? 'loose' : state.tension < low ? 'reel' : state.mode === 'loose' && state.tension > 45 ? 'loose' : 'reel';
                if (want !== state.mode && plan?.want !== want) plan = { want, at: state.frame + delay() };
                if (plan && state.frame >= plan.at) { applyCommand(state, { type: 'hold', mode: plan.want }); plan = null; }
            } else hookAt = null;
            step(state);
        }
    }
    return state;
}
