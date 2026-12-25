/**
 * CPU の打ち方（DOM に依存しない）
 * - 駒を穴へ送るための「当てる点」を計算して向きを決め、物理で試して良い打ちを選ぶ
 * - 手元の揺れには、シードと手数と席から作った乱数を使う。試す数は決まっていて、時間では切らない
 * - やさしい：当てる点をねらうだけで、大きくぶれる。ふつう：少しだけ試す。つよい：多く試し、ぶれに強い打ちを選ぶ
 */
import { runShot, aimAt, freePos, POCKETS, COIN_R, STRIKER_R } from './physics.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

export const PROFILES = {
    easy: { limit: 0, aimNoise: 0.03, powerNoise: 0.1, randomRate: 0.2 },
    normal: { limit: 48, positions: [-0.7, 0, 0.7], powers: [0.35, 0.55], aimNoise: 0.02, powerNoise: 0.06, randomRate: 0 },
    strong: { limit: 240, positions: [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9], powers: [0.24, 0.34, 0.46, 0.6, 0.8], robust: 4, aimNoise: 0.002, powerNoise: 0.008, randomRate: 0 }
};

export function cpuSeat(game) {
    if (game.isOver()) return null;
    return game.players[game.current].isCPU ? game.current : null;
}
export const isCpuTurn = (game) => cpuSeat(game) !== null;

function cpuRandom(game, seat) {
    let h = (game.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round4 = (v) => Math.round(v * 10000) / 10000 || 0;
const gauss = (random) => (random() + random() + random() + random() - 2) * 1.7320508;

const pocketDistance = (c) => Math.min(...POCKETS.map(([x, y]) => Math.sqrt((c.x - x) ** 2 + (c.y - y) ** 2)));

// 打ったあとの良さ
function evaluate(game, seat, result) {
    const s = game.state;
    const own = game.colorOf(seat);
    let v = result.striker ? -30 : 0;
    let mine = 0;
    for (const c of result.sunk) {
        if (c.c === own) mine++;
        else if (c.c !== 'q') v -= 9;
    }
    v += mine * 10;
    const canRed = game.left(own) < 9;
    if (result.sunk.some(c => c.c === 'q')) v += canRed || mine ? 8 : -2;
    if (s.pending === seat && mine) v += 12;
    const red = s.pending === seat || result.sunk.some(c => c.c === 'q');
    if (s.queenBy === null && !red && game.left(own) - mine <= 0) v -= 25;
    for (const c of result.coins) {
        const near = Math.max(0, 1 - pocketDistance(c) / 900);
        if (c.c === own) v += near * 2;
        else if (c.c !== 'q') v -= near * 1.5;
    }
    return v;
}

// 狙う駒を穴へまっすぐ送る打ち方の候補
function aimed(game, seat, positions) {
    const coins = game.state.coins;
    const own = game.colorOf(seat);
    let targets = coins.filter(c => c.c === own || (c.c === 'q' && game.state.queenBy === null && game.left(own) < 9));
    const pending = game.state.pending === seat;
    if (pending) targets = coins.filter(c => c.c === own);
    else if (game.state.queenBy === null && game.left(own) === 1) targets = coins.filter(c => c.c === 'q');
    if (!targets.length) targets = coins;
    const list = [];
    for (const c of targets) {
        for (const [px, py] of POCKETS) {
            const dx = c.x - px;
            const dy = c.y - py;
            const len = Math.sqrt(dx * dx + dy * dy) || 1;
            const gx = c.x + dx / len * (COIN_R + STRIKER_R - 4);
            const gy = c.y + dy / len * (COIN_R + STRIKER_R - 4);
            for (const p of positions) {
                const pos = freePos(coins, seat, p);
                const aim = aimAt(seat, pos, gx, gy);
                if (aim === null) continue;
                const s = aimAt(seat, pos, c.x, c.y);
                if (s === null) continue;
                // まっすぐ当てて穴へ向かう打ちほど先に試す
                const toStriker = len;
                list.push({ pos, aim, ease: Math.abs(aim - s) * 3000 + toStriker });
            }
        }
    }
    return list.sort((a, b) => a.ease - b.ease);
}

export function search(game, seat, profile = PROFILES.strong) {
    const coins = game.state.coins;
    const value = (shot) => evaluate(game, seat, runShot(coins, shot, seat));
    const candidates = [];
    for (const c of aimed(game, seat, profile.positions)) {
        for (const power of profile.powers) candidates.push({ pos: c.pos, aim: c.aim, power });
        if (candidates.length >= profile.limit) break;
    }
    // 穴へまっすぐ送れない盤では、壁の跳ね返りに賭ける打ち方も試す
    const random = cpuRandom(game, seat);
    for (let i = 0; i < profile.limit / 4; i++) candidates.push({ pos: freePos(coins, seat, round4(random() * 2 - 1)), aim: round4(random() * 1.4 - 0.7), power: round4(0.35 + random() * 0.5) });
    const scored = candidates.map(shot => ({ shot, value: value(shot) }));
    scored.sort((a, b) => b.value - a.value);
    if (!profile.robust) return scored[0];
    let best = null;
    for (const c of scored.slice(0, profile.robust)) {
        let sum = c.value * 2;
        for (const [da, dp] of [[0.004, 0], [-0.004, 0], [0, 0.012], [0, -0.012]]) {
            sum += value({ pos: c.shot.pos, aim: clamp(c.shot.aim + da, -1, 1), power: clamp(c.shot.power + dp, 0, 1) });
        }
        if (!best || sum / 6 > best.value) best = { shot: c.shot, value: sum / 6 };
    }
    return best;
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    if (!game.actors().includes(seat)) return null;
    const random = cpuRandom(game, seat);
    let shot;
    if (profile.randomRate && random() < profile.randomRate) {
        shot = { pos: random() * 1.6 - 0.8, aim: random() - 0.5, power: 0.3 + random() * 0.5 };
    } else if (!profile.limit) {
        const list = aimed(game, seat, [random() * 1.4 - 0.7]);
        shot = list.length ? { ...list[Math.floor(random() * Math.min(4, list.length))], power: 0.45 } : { pos: 0, aim: 0, power: 0.6 };
    } else {
        shot = search(game, seat, profile).shot;
    }
    return {
        type: 'flick',
        pos: round4(clamp(shot.pos, -1, 1)),
        aim: round4(clamp(shot.aim + gauss(random) * profile.aimNoise, -1, 1)),
        power: round4(clamp(shot.power + gauss(random) * profile.powerNoise, 0, 1))
    };
}

export function runCpuStep(game, profile = PROFILES.normal, seat = cpuSeat(game)) {
    if (seat === null || game.isOver() || !game.actors().includes(seat)) return false;
    return game.applyCommand(seat, chooseCpuCommand(game, seat, profile));
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return { type: 'flick', ...search(game, seat, PROFILES.strong).shot };
}
