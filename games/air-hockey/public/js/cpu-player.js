/**
 * CPU：目標位置を決める（game.js の step が、CPU の席について毎フレーム呼ぶ）
 * 乱数は、シードとフレーム数と席から決まる（状態を持たない。同じ試合は同じ動きになる）
 * 強さは、反応の間隔（think）・予測と狙いの誤差（noise）・攻めに出る積極さ（attack）・狙い方で変わる
 * 計算は「自分が台の下」になるように座標を裏返して行う（席1は x・y を反転する）
 */

import { createNormalizeLevel } from './cpu-levels.js';
import { FP, W, H, R_PUCK, R_MALLET, GOAL_L, GOAL_R, malletRange, goalShift } from './table.js';

// パックが2つのときは、自分のゴールに近い・向かってくる方を相手にする
function targetPuck(game, seat) {
    if (!game.puck2) return game.puck;
    const danger = (p) => (p.wait > 0 ? -Infinity : seat === 0 ? p.y + p.vy * 12 : H * FP - p.y - p.vy * 12);
    return danger(game.puck2) > danger(game.puck) ? game.puck2 : game.puck;
}

export const normalizeLevel = createNormalizeLevel();
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

const CLEAR = R_PUCK + R_MALLET + 14;  // パックに触らずに横を抜けるための、中心どうしの間

const PARAMS = {
    easy: { think: 22, noise: 110, attack: 0.35, aimOpp: false, defY: 140, lazy: 0.45 },
    normal: { think: 8, noise: 40, attack: 0.8, aimOpp: false, defY: 120, lazy: 0.1 },
    strong: { think: 3, noise: 6, attack: 1, aimOpp: true, defY: 105, lazy: 0 }
};

const rnd = (game, seat, k) => {
    let h = (game.options.seed | 0) ^ Math.imul(game.frame | 0, 0x9E3779B1) ^ Math.imul(seat * 7 + k + 1, 0x85EBCA77);
    h = Math.imul(h ^ (h >>> 15), 0x2C1B3C6D);
    h = Math.imul(h ^ (h >>> 12), 0x297A2D39);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
};

const clampU = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// 壁で折り返した x（パックが y に着くときの x を予測する用）
function fold(x, lo, hi) {
    const span = hi - lo;
    let t = (x - lo) % (2 * span);
    if (t < 0) t += 2 * span;
    return lo + (t > span ? 2 * span - t : t);
}

// パックが自分とゴールの間にあるとき、まっすぐ戻ると自分のゴールへ押し込むので、先に横へよける目標を返す（よけなくてよければ null）
function detour(m, puck, tx, ty) {
    if (m.y > puck.y + R_PUCK || ty < m.y) return null;
    const dx = tx - m.x;
    const dy = ty - m.y;
    const len2 = dx * dx + dy * dy || 1;
    const t = clampU(((puck.x - m.x) * dx + (puck.y - m.y) * dy) / len2, 0, 1);
    if (Math.hypot(m.x + dx * t - puck.x, m.y + dy * t - puck.y) > CLEAR) return null;
    let side = m.x >= puck.x ? 1 : -1;
    if (puck.x + side * CLEAR > W - R_MALLET || puck.x + side * CLEAR < R_MALLET) side = -side;
    const x = puck.x + side * CLEAR;
    // 横にずれきるまでは、下がらない
    return { x, y: Math.abs(m.x - puck.x) >= R_PUCK + R_MALLET && (m.x - puck.x) * side > 0 ? ty : Math.min(m.y, puck.y - CLEAR) };
}

// 毎フレーム呼ばれる。反応の間隔（think）ごとに目標を決め直す
export function cpuThink(game, seat) {
    if (game.phase === 'over') return;
    const P = PARAMS[normalizeLevel(game.players[seat].level ?? game.options.level)];
    if ((game.frame + seat * 3) % P.think !== 0) return;
    const target = planTarget(game, seat);
    game.mallets[seat].tx = target.tx;
    game.mallets[seat].ty = target.ty;
}

// その席の「今おすすめの目標位置」（FP）。状態は変えない
export function planTarget(game, seat) {
    const level = normalizeLevel(game.players[seat].level ?? game.options.level);
    const P = PARAMS[level];
    const flip = seat === 1;
    const fx = (v) => (flip ? W - v / FP : v / FP);
    const fy = (v) => (flip ? H - v / FP : v / FP);
    const fv = (v) => (flip ? -v / FP : v / FP);
    const real = targetPuck(game, seat);
    const puck = { x: fx(real.x), y: fy(real.y), vx: fv(real.vx), vy: fv(real.vy) };
    const me = game.mallets[seat];
    const opp = game.mallets[1 - seat];
    const m = { x: fx(me.x), y: fy(me.y) };
    const o = { x: fx(opp.x), y: fy(opp.y) };
    const n1 = (rnd(game, seat, 1) - 0.5) * 2 * P.noise;
    const n2 = (rnd(game, seat, 2) - 0.5) * 2 * P.noise;
    const speed = Math.hypot(puck.vx, puck.vy);
    const inMyHalf = puck.y > H / 2;
    const lo = R_MALLET;
    const hi = W - R_MALLET;
    let tx;
    let ty;

    if (game.phase === 'serve' && game.serveTo !== seat && !game.puck2) {
        tx = W / 2; ty = H - 150;
    } else if (puck.vy > 1.5 && !(inMyHalf && speed < 4)) {
        // 守り：こちらへ向かうパックの、守りの線での位置を予測して待つ
        const defY = H - P.defY;
        const t = Math.max(0, (defY - puck.y) / puck.vy);
        const px = fold(puck.x + puck.vx * t, R_PUCK, W - R_PUCK) + n1;
        tx = px;
        ty = defY;
        // 強い CPU は、近づいたパックを前へ出て打ち返す
        if (level !== 'easy' && puck.y > H * 0.52 && puck.y < H - 200 && Math.abs(puck.x - m.x) < 160) {
            tx = puck.x + puck.vx * 2;
            ty = clampU(puck.y + 20, H / 2 + 40, H - 120);
        }
    } else if (inMyHalf && speed < 14 && rnd(game, seat, 3) < P.attack) {
        // 攻め：パックの後ろへ回り込み、ゴールへ向かって打つ
        const shift = goalShift(game.frame, 0, game.options.moving); // 相手のゴールのずれ（裏返した座標でも同じ値）
        const aimX = shift + (P.aimOpp
            ? (o.x - shift < W / 2 ? GOAL_R - 50 : GOAL_L + 50)
            : W / 2 + n2);
        const ax = aimX - puck.x;
        const ay = -puck.y - 30;
        const len = Math.hypot(ax, ay) || 1;
        const dx = ax / len;
        const dy = ay / len;
        const along = (m.x - puck.x) * dx + (m.y - puck.y) * dy;
        const lateral = (m.x - puck.x) * -dy + (m.y - puck.y) * dx;
        if (along < -(R_PUCK + R_MALLET) + 18 && Math.abs(lateral) < 45) {
            tx = puck.x + dx * 70;
            ty = puck.y + dy * 70;
        } else {
            const side = lateral >= 0 ? 1 : -1;
            const back = R_PUCK + R_MALLET + 22;
            tx = puck.x - dx * back + -dy * side * (along > -20 ? 80 : 0);
            ty = puck.y - dy * back + dx * side * (along > -20 ? 80 : 0);
        }
    } else {
        // 待ち：ゴールの前で、パックの x にゆるく合わせる
        tx = W / 2 + (puck.x - W / 2) * 0.35;
        ty = H - 140;
        if (rnd(game, seat, 4) < P.lazy) { tx = m.x; ty = m.y; }
    }
    const around = inMyHalf ? detour(m, puck, tx, ty) : null;
    if (around) { tx = around.x; ty = around.y; }
    // 自分の側の範囲に収め、席ごとの座標へ戻す
    const r = malletRange(0);
    tx = clampU(tx, lo, hi);
    ty = clampU(ty, r.minY / FP, r.maxY / FP);
    const gx = flip ? W - tx : tx;
    const gy = flip ? H - ty : ty;
    const rr = malletRange(seat);
    return { tx: clampU(Math.round(gx) * FP, rr.minX, rr.maxX), ty: clampU(Math.round(gy) * FP, rr.minY, rr.maxY) };
}

// 席のおすすめの操作（共通のオンライン試験と online-e2e が使う）。advance は試験のための早送り（フレーム数）
export function suggest(game, seat) {
    if (game.phase === 'over' || !game.players[seat]) return null;
    const t = planTarget(game, seat);
    return { type: 'move', x: Math.round(t.tx / FP), y: Math.round(t.ty / FP), advance: 10 };
}
