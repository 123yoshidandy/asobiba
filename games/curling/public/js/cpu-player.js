/**
 * CPU の投げ方を決める（DOM に依存しない）
 * - 石の位置は全員に見えているので、隠れた情報はない。CPU は物理（physics.js）をそのまま何通りも試して、評価の高い投げを選ぶ
 * - ゲームの乱数は使わない。揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 候補は、向き × 強さ × カール（時計回り・反時計回り）の格子。粗い格子で全部試し、上位をさらに細かく試す
 *   試す数は決まっていて、時間では切らない（端末の速さで手が変わらない）
 * - やさしい：3割は、向きも強さもでたらめに投げる。残りは、ハウスの中心を狙うが、向きも強さも大きくぶれる
 *   ふつう：ハウスの中心（ボタン）に止まる投げを選ぶ（ほかの石は気にしない）。向きも強さも、少しぶれる
 *   つよい：状況で選ぶ。ボタンの近くに止める（ドロー）・前に置く（ガード）・相手の石をはじき出す（テイクアウト）を、
 *          そのエンドの得点の見込みで比べる。ぶれはごくわずか
 * - CPU はスイープをしない（簡略化）
 * - ヒントは強さによらず、つよいと同じ読み（ぶれなし）で選び、止まる位置の見込みを添える
 */
import { runThrow, scoreEnd, distanceToTee, applyProtect, PROTECTED_THROWS, HOG_Y, TEE_X, TEE_Y, HOUSE_R } from './physics.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { mode: 'draw', aimNoise: 0.22, powerNoise: 0.16, randomRate: 0.3 },
    normal: { mode: 'draw', aimNoise: 0.035, powerNoise: 0.02, randomRate: 0 },
    strong: { mode: 'plan', aimNoise: 0.006, powerNoise: 0.004, randomRate: 0 },
    random: { mode: 'draw', aimNoise: 0, powerNoise: 0, randomRate: 1 } // でたらめに投げる（強さを測る比較用）
};

// 画面で選ぶ強さ
export { CPU_LEVELS };

// 旧い強さの id（hard・expert・practice など）を今の id に読み替える（保存した設定や部屋の設定を読むときに通す）

export const normalizeLevel = createNormalizeLevel();

// 今、操作できる CPU の席（なければ null）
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
const round4 = (v) => Math.round(v * 10000) / 10000;

// 平均 0・標準偏差 1 に近い乱数（一様乱数 4 つの和。三角関数を使わない）
const gauss = (random) => (random() + random() + random() + random() - 2) * 1.7320508;

const steps = (from, to, by) => {
    const list = [];
    for (let v = from; v <= to + 1e-9; v += by) list.push(round4(v));
    return list;
};

// ---- 投げ方の評価 ----

// ドロー（ボタンに止める）：投げた石がボタンに近いほどよい。出てしまったら悪い
function evalDraw(result, ctx) {
    const t = result.thrown;
    const lost = result.outs.filter(o => o.seat === ctx.seat && o.id !== t.id).length;
    if (t.out) return -30 - 3 * lost;
    return -distanceToTee(t) - 3 * lost;
}

// ガードゾーン（ホッグラインとハウスの間で、中心線に近い）の石か
const inGuardZone = (s) => s.y > HOG_Y + 0.4 && s.y < TEE_Y - HOUSE_R - 0.2 && Math.abs(s.x - TEE_X) < 1.1;

// 状況で選ぶ：いま、このエンドが終わったときの得点の見込みを中心に、石の近さ・ガード・取った取られたを足す
function evalPlan(result, ctx) {
    const stones = result.stones;
    const score = scoreEnd(stones);
    const me = ctx.seat;
    let v = 0;
    if (score.seat === me) v += 10 * score.points;
    else if (score.seat !== null) v -= 10 * score.points;
    const mine = score.nearest[me];
    const theirs = score.nearest[1 - me];
    if (mine !== null) v += HOUSE_R + 0.5 - mine;
    if (theirs !== null) v -= HOUSE_R + 0.5 - theirs;
    // 外へ出た・はじき出された石
    for (const o of result.outs) {
        if (o.id === result.thrown.id) {
            if (o.seat === me) v -= 1.5; // 投げた石が出た
            continue;
        }
        v += o.seat === me ? -3 : 3;
    }
    // ガード：あとに投げる数が残るうちは、守りの石に少し価値を付ける（ハンマーのときは、自分の石の前がふさがるので小さく）
    if (ctx.throwsAfter >= 2) {
        const guardValue = ctx.hammer === me ? 0.3 : 1.2;
        for (const s of stones) {
            if (!inGuardZone(s)) continue;
            v += s.seat === me ? guardValue : -0.6;
        }
    }
    return v;
}

// ---- 探索 ----

const COARSE_AIMS = steps(-1, 1, 0.1);
const COARSE_POWERS = { draw: steps(0.42, 0.62, 0.02), plan: steps(0.3, 1, 0.04) };
const FINE_AIM = [-0.05, -0.025, 0, 0.025, 0.05];
const FINE_POWER = { draw: [-0.01, -0.005, 0, 0.005, 0.01], plan: [-0.02, -0.01, 0, 0.01, 0.02] };
const KEEP = 4; // 粗い格子の上位をいくつ細かく見るか

// seat の手番の最良の投げ（スイープなし）を探す。mode：'draw'（ボタンを狙う）か 'plan'（状況で選ぶ）
// 返り値：{ shot, result, value }
export function search(game, seat, mode = 'plan') {
    const stones = game.state.stones;
    const id = game.state.nextId;
    const thrownCount = game.state.thrown[0] + game.state.thrown[1];
    const ctx = { seat, hammer: game.hammer, throwsAfter: game.throwsPerTeam * 2 - thrownCount - 1 };
    const protect = game.mode === 'doubles' && thrownCount < PROTECTED_THROWS;
    const evaluate = mode === 'draw' ? evalDraw : evalPlan;
    const trial = (aim, power, curl) => {
        const shot = { aim: round4(clamp(aim, -1, 1)), power: round4(clamp(power, 0, 1)), curl, sweeps: [] };
        const raw = runThrow(stones, shot, seat, id);
        const result = protect ? applyProtect(stones, raw, seat, id) : raw;
        return { shot, result, value: evaluate(result, ctx) };
    };
    const coarse = [];
    for (const curl of ['in', 'out']) {
        for (const power of COARSE_POWERS[mode]) {
            for (const aim of COARSE_AIMS) coarse.push(trial(aim, power, curl));
        }
    }
    // 値が同じなら、先に試したものを残す（並びは決まっているので、結果は毎回同じ）
    coarse.sort((a, b) => b.value - a.value);
    let best = coarse[0];
    for (const c of coarse.slice(0, KEEP)) {
        for (const da of FINE_AIM) {
            for (const dp of FINE_POWER[mode]) {
                if (da === 0 && dp === 0) continue;
                const t = trial(c.shot.aim + da, c.shot.power + dp, c.shot.curl);
                if (t.value > best.value) best = t;
            }
        }
    }
    return best;
}

// 実行のぶれ（向きと強さ）を足す
function perturb(shot, profile, random) {
    return {
        type: 'throw',
        aim: round4(clamp(shot.aim + gauss(random) * profile.aimNoise, -1, 1)),
        power: round4(clamp(shot.power + gauss(random) * profile.powerNoise, 0, 1)),
        curl: shot.curl,
        sweeps: []
    };
}

function randomShot(random) {
    return {
        type: 'throw',
        aim: round4(random() * 2 - 1),
        power: round4(0.25 + random() * 0.75),
        curl: random() < 0.5 ? 'in' : 'out',
        sweeps: []
    };
}

// パワープレーの判断（ミックスダブルス）：やさしいは使わない。ほかは、後半のエンドで大きく勝っていなければ使う
function choosePower(game, seat, profile, random) {
    const { end, totals } = game.state;
    const use = profile !== PROFILES.easy && end >= 2 && totals[seat] - totals[1 - seat] <= 1;
    return { type: 'setup', power: use ? (random() < 0.5 ? 'left' : 'right') : 'none' };
}

// 席の投げ方を決める
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    if (!game.actors().includes(seat)) return null;
    const random = cpuRandom(game, seat);
    if (game.choosing) return choosePower(game, seat, profile, random);
    if (profile.randomRate && random() < profile.randomRate) return randomShot(random);
    const best = search(game, seat, profile.mode);
    return perturb(best.shot, profile, random);
}

// CPU の1手を進める。選んだ手が通らなければ、代表の手を試す（止まらないように）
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

// ヒント：自分の番に、おすすめの投げ（向き・強さ・カール）を返す。つよいと同じ読みで、強さによらない
// target は、止まる位置の見込み（出てしまうなら null）。状態は変えず、ゲームの乱数も使わない
export function suggest(game, seat) {
    if (game.isOver() || game.choosing || !game.actors().includes(seat)) return null;
    const best = search(game, seat, 'plan');
    const t = best.result.thrown;
    return {
        type: 'throw', ...best.shot,
        target: t.out ? null : { x: round4(t.x), y: round4(t.y) }
    };
}
