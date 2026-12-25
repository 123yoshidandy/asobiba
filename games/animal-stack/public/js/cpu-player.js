/**
 * CPU の置き方（DOM に触れない）
 *
 * 置く位置と向きの候補を、局面の写しで実際に落としてみて選ぶ。読みの打ち切りは、時間ではなく
 * 「試した候補の数」と「進めた刻み×物の数」で決めるので、どの端末でも同じ手になる。迷いはシード付きの乱数
 *   easy    試さずに、ほぼ当てずっぽうで置く
 *   normal  少しの候補を試して選び、手元が少し狂う
 *   strong  多くの候補を試し、低くまとまる置き方を選ぶ
 */

import { createRandom } from './random.js';
import { applyCommand, MAX_X, stacked, step, towerTop } from './game.js';

export const LIMITS = {
    easy: { tries: 0, budget: 0, jitter: 0 },
    normal: { tries: 8, budget: 14000, jitter: 9 },
    strong: { tries: 60, budget: 60000, jitter: 0 }
};

const ROTATIONS = [0, 12, 6, 18, 2, 22];
const XS = [0, -18, 18, -36, 36, -54, 54, -72, 72, -9, 9, -27, 27];

export function cloneGame(game) {
    return { ...game, bodies: game.bodies.map(b => ({ ...b })), kinds: game.kinds.slice(), log: game.log.slice(), cache: new Map() };
}

// 落としてみた結果の良さ。落ちたら -Infinity
function evaluate(before, after) {
    if (after.over) return -Infinity;
    let mass = 0, moment = 0;
    for (const b of after.bodies) {
        mass += b.shape.mass;
        moment += b.x * b.shape.mass;
    }
    const placed = after.bodies[after.bodies.length - 1];
    return -(towerTop(after) - towerTop(before)) - Math.abs(moment / mass) * 0.8 - Math.abs(placed.x) * 0.25 - after.steps * 0.02;
}

const clampX = (x) => Math.max(-MAX_X, Math.min(MAX_X, Math.round(x)));

// 候補を1つ試すたびに yield する。返り値：{ type: 'drop', x, r }
// limits：試す量の上限（オンラインの CPU は、始めにまとめて打つので小さくする）
export function* think(game, level = 'normal', limits = LIMITS) {
    const limit = limits[level] ?? limits.normal;
    const random = createRandom((game.seed ^ Math.imul(game.log.length + 1, 0x9e3779b1)) >>> 0);
    const pick = (list) => list[Math.floor(random() * list.length)];
    if (!limit.tries) return { type: 'drop', x: clampX((random() - 0.5) * 170), r: Math.floor(random() * 24) };
    // つよいは、向きと位置の組を、置きやすい順（平らな向き・まん中）に試す。ふつうは、でたらめに数個
    const list = [];
    if (level === 'strong') {
        for (let i = 0; i < XS.length + ROTATIONS.length; i++) {
            for (let k = 0; k < ROTATIONS.length; k++) {
                const j = i - k;
                if (j >= 0 && j < XS.length) list.push({ x: XS[j], r: ROTATIONS[k] });
            }
        }
    } else {
        for (let i = 0; i < limit.tries; i++) list.push({ x: clampX((random() - 0.5) * 100), r: pick(ROTATIONS.slice(0, 4)) });
    }
    let best = null;
    let used = 0;
    let tried = 0;
    for (const candidate of list) {
        // 1つも立たないうちは、打ち切らずに候補を探し続ける
        if (tried >= limit.tries && best && best.score > -Infinity) break;
        if (used >= limit.budget && (best?.score > -Infinity || used >= limit.budget * 2)) break;
        const trial = cloneGame(game);
        trial.mode = 'solo';
        if (!applyCommand(trial, { type: 'drop', ...candidate })) continue;
        while (step(trial)) { /* 静まるまで */ }
        used += trial.steps * trial.bodies.length;
        tried++;
        const score = evaluate(game, trial);
        if (!best || score > best.score) best = { ...candidate, score };
        yield { tried, used };
    }
    const jitter = limit.jitter ? (random() - 0.5) * 2 * limit.jitter : 0;
    return { type: 'drop', x: clampX(best.x + jitter), r: best.r };
}

export function chooseMove(game, level = 'normal', limits = LIMITS) {
    const search = think(game, level, limits);
    let next = search.next();
    while (!next.done) next = search.next();
    return next.value;
}

// ヒント（おすすめの置き方）
export const suggest = (game) => chooseMove(game, 'strong');

export { stacked };
