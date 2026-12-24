/**
 * CPU の打ち方を決める（DOM に依存しない）
 * - 盤は全員に見えている。CPU は物理（physics.js）で何通りも試して、点の見込みが高い打ち方を選ぶ
 * - ゲームの乱数は使わない。手元の揺れには、シードと手数と席から作った別の乱数を使う
 * - 試す数は決まっていて、時間では切らない（端末の速さで手が変わらない）
 * - やさしい：3割はでたらめ。残りは中心を狙う（相手の円盤があれば、その1つを狙う）。大きくぶれる
 *   ふつう：相手の円盤と中心を狙う打ち方を少しだけ試して選ぶ。少しぶれる
 *   つよい：位置・狙い・強さを多く試し、上位はぶれても崩れにくいものを選ぶ。ぶれはごくわずか
 * - ヒントは、つよいと同じ読み（ぶれなし）
 */
import { runShot, aimAt, discValue, DISC_R, BOARD_R } from './physics.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

export const PROFILES = {
    easy: { mode: 'rough', aimNoise: 0.12, powerNoise: 0.12, randomRate: 0.3 },
    normal: { mode: 'search', positions: [-0.5, 0, 0.5], offsets: [0], powers: [0.22, 0.34, 0.5, 0.72], aimNoise: 0.018, powerNoise: 0.035, randomRate: 0 },
    strong: { mode: 'search', positions: [-1, -0.6, -0.25, 0, 0.25, 0.6, 1], offsets: [-1.2, 0, 1.2], powers: [0.2, 0.26, 0.32, 0.4, 0.52, 0.68, 0.88], limit: 500, robust: 5, aimNoise: 0.004, powerNoise: 0.008, randomRate: 0 }
};

export function cpuSeat(game) {
    if (game.isOver()) return null;
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}
export const isCpuTurn = (game) => cpuSeat(game) !== null;

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round4 = (v) => Math.round(v * 10000) / 10000 || 0;
const gauss = (random) => (random() + random() + random() + random() - 2) * 1.7320508;

// 打ったあとの盤の良さ（自分 − 相手）。盤の点に、中心からの近さを少し足す
function evaluate(result, seat, holes) {
    let v = 0;
    for (const h of result.holes) v += h.seat === seat ? 20 : -20;
    v += (holes[seat] - holes[1 - seat]) * 20;
    for (const d of result.discs) {
        const dist = Math.sqrt(d.x * d.x + d.y * d.y) / BOARD_R;
        // 相手の番に狙われることを考え、自分の円盤は点の7掛けで数える
        v += d.seat === seat ? discValue(d) * 0.7 + (1 - dist) * 2 : -(discValue(d) + (1 - dist) * 3);
    }
    if (!result.valid) v -= 6;
    return v;
}

// 狙う点：相手の円盤（少し横にずらしたものも）と、中心のまわり
function targetsOf(discs, seat, offsets) {
    const list = [];
    for (const d of discs) {
        if (d.seat === seat) continue;
        const len = Math.sqrt(d.x * d.x + d.y * d.y) || 1;
        for (const k of offsets) list.push([d.x - d.y / len * k * DISC_R, d.y + d.x / len * k * DISC_R]);
    }
    if (!list.length) list.push([0, 0], [-90, 0], [90, 0], [-45, 0], [45, 0]);
    else list.push([0, 0]);
    return list;
}

function candidates(game, seat, profile) {
    const list = [];
    const targets = targetsOf(game.state.discs, seat, profile.offsets);
    for (const pos of profile.positions) {
        for (const [tx, ty] of targets) {
            const aim = aimAt(seat, pos, tx, ty);
            for (const power of profile.powers) list.push({ pos, aim, power });
        }
    }
    // 多すぎるときは、同じ間隔で抜き出す（毎回同じ）
    if (profile.limit && list.length > profile.limit) {
        const stride = list.length / profile.limit;
        return Array.from({ length: profile.limit }, (_, i) => list[Math.floor(i * stride)]);
    }
    return list;
}

// seat の良い打ち方を探す。返り値：{ shot, value }
export function search(game, seat, profile = PROFILES.strong) {
    const { discs, holes, nextId } = game.state;
    const value = (shot) => evaluate(runShot(discs, shot, seat, nextId), seat, holes);
    const scored = candidates(game, seat, profile).map(shot => ({ shot, value: value(shot) }));
    scored.sort((a, b) => b.value - a.value);
    if (!profile.robust) return scored[0];
    // 上位は、少しずれた打ち方の結果も合わせて比べる
    let best = null;
    for (const c of scored.slice(0, profile.robust)) {
        let sum = c.value * 2;
        for (const [da, dp] of [[0.006, 0], [-0.006, 0], [0, 0.012], [0, -0.012]]) {
            sum += value({ pos: c.shot.pos, aim: clamp(c.shot.aim + da, -1, 1), power: clamp(c.shot.power + dp, 0, 1) });
        }
        if (!best || sum / 6 > best.value) best = { shot: c.shot, value: sum / 6 };
    }
    return best;
}

function perturb(shot, profile, random) {
    return {
        type: 'flick',
        pos: shot.pos,
        aim: round4(clamp(shot.aim + gauss(random) * profile.aimNoise, -1, 1)),
        power: round4(clamp(shot.power + gauss(random) * profile.powerNoise, 0, 1))
    };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    if (!game.actors().includes(seat)) return null;
    const random = cpuRandom(game, seat);
    if (profile.randomRate && random() < profile.randomRate) {
        return { type: 'flick', pos: round4(random() * 2 - 1), aim: round4(random() * 1.2 - 0.6), power: round4(0.15 + random() * 0.7) };
    }
    if (profile.mode === 'rough') {
        const enemies = game.state.discs.filter(d => d.seat !== seat);
        const target = enemies.length ? enemies[Math.floor(random() * enemies.length)] : { x: 0, y: 0 };
        const pos = round4(random() * 1.4 - 0.7);
        return perturb({ pos, aim: aimAt(seat, pos, target.x, target.y), power: enemies.length ? 0.5 : 0.3 }, profile, random);
    }
    return perturb(search(game, seat, profile).shot, profile, random);
}

export function runCpuStep(game, profile = PROFILES.normal, seat = cpuSeat(game)) {
    if (seat === null || game.isOver() || !game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return game.legalActions().some(a => game.applyCommand(seat, a));
}

// ヒント：自分の番のおすすめ（状態は変えない）
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return { type: 'flick', ...search(game, seat, PROFILES.strong).shot };
}
