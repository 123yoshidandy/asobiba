/**
 * 自動の打ち手。分かれ目ごとに、次に通る電車の行き先へ向ける
 * delay：向きを変える必要が出てから押すまでの秒（[短い, 長い]） / miss：見落として遅れる割合
 */
import { FPS, createGame, step, applyCommand, track, speedOf } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

export function play({ level, stage, seed, delay = [0, 0], miss = 0, botSeed = 1 }) {
    const state = createGame({ level, stage, seed });
    const map = track(stage);
    const speed = speedOf(state);
    const rand = createRandom(botSeed);
    const waiting = {};
    while (state.phase === 'play' && state.frame < 60 * 600) {
        for (const node of map.switches) {
            let want = null;
            let soonest = Infinity;
            for (const train of [...state.trains, ...state.queue.slice(0, 2)]) {
                const pass = map.routes[train.plan].passes.find(p => p.node === node);
                if (!pass) continue;
                const eta = train.spawn === undefined ? (pass.at - train.travel + 1) / speed : (train.spawn - state.frame) / FPS + pass.at / speed;
                if (eta >= 0 && eta < soonest) { soonest = eta; want = pass.dir; }
            }
            if (want === null || want === state.switches[node]) { delete waiting[node]; continue; }
            if (waiting[node]?.want !== want) {
                const wait = delay[0] + rand() * (delay[1] - delay[0]) + (rand() < miss ? 2.5 : 0);
                waiting[node] = { want, at: state.frame + Math.round(wait * FPS) };
            }
            if (state.frame >= waiting[node].at) {
                applyCommand(state, { type: 'switch', node });
                delete waiting[node];
            }
        }
        step(state);
    }
    return state;
}
