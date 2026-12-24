/**
 * 盤の物理（DOM に依存しない。ブラウザ・サーバー・テストで同じものを使う）
 * - 長さは盤の単位。中心が (0,0)、x は右、y は下。外周の線の半径が 1000
 * - 固定の時間刻み（STEP = 1/240 秒）で進める。描画の速さには依存しない
 * - 計算に使うのは + - * / と sqrt だけ（sin・cos・hypot は環境で最後の桁が違うことがあるので使わない）。
 *   同じ盤と打ち方からは、どの環境でも同じ結果になる
 * - 寸法の比は、ふつうの盤（外の線の直径 26 インチ、円盤 1 1/4 インチ、穴 1 3/8 インチ）に合わせる
 */

export const STEP = 1 / 240;
export const BOARD_R = 1000;       // 外周の線（弾く位置の線）の半径
export const RING15 = 308;         // 15点の輪（この線の上に杭が立つ）
export const RING10 = 615;         // 10点の輪
export const DISC_R = 48;          // 円盤の半径
export const HOLE_R = 53;          // 中心の穴の半径
export const PEG_R = 16;           // 杭の半径
export const HOLE_REACH = 22;      // 円盤の中心がこの距離に入り、遅ければ穴に落ちる
export const HOLE_SPEED = 800;     // これより速いと、穴の上を通り過ぎる
export const FRICTION = 2200;      // 1秒に落ちる速さ
export const STOP_SPEED = 40;
export const MAX_STEPS = 1920;     // 1打の上限（8秒）
export const RESTITUTION = 0.9;    // 円盤どうしの反発
export const PEG_RESTITUTION = 0.75;

// 8本の杭（15点の輪の上、22.5° から 45° ごと。値は先に計算して置く）
const A = 284.56;
const B = 117.87;
export const PEGS = [[A, B], [B, A], [-B, A], [-A, B], [-A, -B], [-B, -A], [B, -A], [A, -B]];

// ---- 打ち方 ----

export const POS_SPAN = 0.7;       // pos が ±1 のときの、弾く位置の x（半径に対する割合。自分の4分の1の弧の中）
export const AIM_SPAN = 1.2;       // aim が ±1 のときの、中心向きからの横の傾き
export const V_MIN = 500;
export const V_MAX = 3900;
export const speedOf = (power) => V_MIN + (V_MAX - V_MIN) * power;

const clean = (v) => Math.round(v * 100) / 100 || 0;   // -0 を作らない
const round4 = (v) => Math.round(v * 10000) / 10000 || 0;

// 打ち方を確かめて整える。pos: -1〜1（弾く位置。弾く人から見て右が +）、aim: -1〜1（中心向きから右が +）、power: 0〜1
export function normalizeShot(command) {
    if (!command || typeof command !== 'object') return { error: '弾き方が正しくありません' };
    const { pos, aim, power } = command;
    const inRange = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
    if (!inRange(pos, -1, 1)) return { error: '弾く位置が正しくありません' };
    if (!inRange(aim, -1, 1)) return { error: '向きが正しくありません' };
    if (!inRange(power, 0, 1)) return { error: '強さが正しくありません' };
    return { shot: { pos: round4(pos), aim: round4(aim), power: round4(power) } };
}

// 席ごとの向き（席0は下から、席1は上から弾く。席1は180°回した形）
export const facingOf = (seat) => (seat === 0 ? 1 : -1);

// 弾く位置（外周の線の上）
export function startPoint(seat, pos) {
    const x = pos * POS_SPAN * BOARD_R;
    const y = Math.sqrt(BOARD_R * BOARD_R - x * x);
    const f = facingOf(seat);
    return { x: x * f || 0, y: y * f };
}

// 弾く向き（長さ1）
export function direction(seat, pos, aim) {
    const p = startPoint(seat, pos);
    const d = Math.sqrt(p.x * p.x + p.y * p.y);
    const ux = -p.x / d;
    const uy = -p.y / d;
    const k = aim * AIM_SPAN;
    const vx = ux - uy * k;        // 弾く人から見た右は (-uy, ux)
    const vy = uy + ux * k;
    const len = Math.sqrt(vx * vx + vy * vy);
    return { x: vx / len, y: vy / len };
}

// 点 (tx, ty) へ向ける aim（範囲外は丸める）
export function aimAt(seat, pos, tx, ty) {
    const p = startPoint(seat, pos);
    const d = Math.sqrt(p.x * p.x + p.y * p.y);
    const ux = -p.x / d;
    const uy = -p.y / d;
    const dx = tx - p.x;
    const dy = ty - p.y;
    const along = dx * ux + dy * uy;
    const side = -dx * uy + dy * ux;
    if (along <= 0) return side > 0 ? 1 : -1;
    return round4(Math.max(-1, Math.min(1, side / along / AIM_SPAN)));
}

// ---- シミュレーション ----

// discs: [{ id, seat, x, y }]（止まっている円盤）に、弾く円盤（id・seat）を足して始める
export function createSim(discs, shot, seat, id) {
    const list = discs.map(d => ({ id: d.id, seat: d.seat, x: d.x, y: d.y, vx: 0, vy: 0, gone: null, struck: false }));
    const p = startPoint(seat, shot.pos);
    const dir = direction(seat, shot.pos, shot.aim);
    const speed = speedOf(shot.power);
    const shooter = { id, seat, x: p.x, y: p.y, vx: dir.x * speed, vy: dir.y * speed, gone: null, struck: false };
    list.push(shooter);
    return {
        discs: list, shooter, seat, step: 0, impact: 0,
        opponentsAtStart: discs.some(d => d.seat !== seat),
        touched: false          // 自分の円盤が相手の円盤に触れたか
    };
}

const moving = (d) => d.vx !== 0 || d.vy !== 0;
export const isMoving = (sim) => sim.discs.some(d => !d.gone && moving(d));

export function stepSim(sim) {
    sim.impact = 0;
    const list = sim.discs;
    for (const d of list) {
        if (d.gone || !moving(d)) continue;
        const speed = Math.sqrt(d.vx * d.vx + d.vy * d.vy);
        const next = speed - FRICTION * STEP;
        if (next < STOP_SPEED) {
            d.vx = 0;
            d.vy = 0;
        } else {
            const k = next / speed;
            d.vx *= k;
            d.vy *= k;
            d.x += d.vx * STEP;
            d.y += d.vy * STEP;
        }
    }
    for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (a.gone) continue;
        for (let j = i + 1; j < list.length; j++) {
            const b = list[j];
            if (b.gone || (!moving(a) && !moving(b))) continue;
            collide(sim, a, b);
        }
    }
    const pegDist = DISC_R + PEG_R;
    for (const d of list) {
        if (d.gone) continue;
        if (moving(d)) {
            for (const [px, py] of PEGS) {
                const dx = d.x - px;
                const dy = d.y - py;
                const d2 = dx * dx + dy * dy;
                if (d2 >= pegDist * pegDist) continue;
                const dist = Math.sqrt(d2);
                const nx = dist > 1e-9 ? dx / dist : 0;
                const ny = dist > 1e-9 ? dy / dist : 1;
                d.x = px + nx * pegDist;
                d.y = py + ny * pegDist;
                const vn = d.vx * nx + d.vy * ny;
                if (vn < 0) {
                    d.vx -= (1 + PEG_RESTITUTION) * vn * nx;
                    d.vy -= (1 + PEG_RESTITUTION) * vn * ny;
                    sim.impact = Math.max(sim.impact, -vn);
                }
            }
        }
        const r2 = d.x * d.x + d.y * d.y;
        if (r2 < HOLE_REACH * HOLE_REACH && d.vx * d.vx + d.vy * d.vy < HOLE_SPEED * HOLE_SPEED) {
            drop(d, 'hole');
        } else {
            // 外周の線を、外へ向かって越えかけたら溝へ
            const limit = BOARD_R - DISC_R;
            if (r2 > limit * limit && d.x * d.vx + d.y * d.vy > 0) drop(d, 'ditch');
        }
    }
    sim.step++;
}

function drop(disc, where) {
    disc.gone = where;
    disc.vx = 0;
    disc.vy = 0;
}

function collide(sim, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d2 = dx * dx + dy * dy;
    const min = DISC_R * 2;
    if (d2 >= min * min) return;
    const d = Math.sqrt(d2);
    const nx = d > 1e-9 ? dx / d : 0;
    const ny = d > 1e-9 ? dy / d : 1;
    const push = (min - d) / 2;
    a.x -= nx * push;
    a.y -= ny * push;
    b.x += nx * push;
    b.y += ny * push;
    const approach = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (approach >= 0) return;
    const j = -(1 + RESTITUTION) * approach / 2;
    a.vx -= j * nx;
    a.vy -= j * ny;
    b.vx += j * nx;
    b.vy += j * ny;
    a.struck = true;
    b.struck = true;
    if (a.seat !== b.seat) sim.touched = true;
    sim.impact = Math.max(sim.impact, j);
}

// 15点の輪の線にかかるか、内側にあるか
const near15 = (d) => d.gone === 'hole' || Math.sqrt(d.x * d.x + d.y * d.y) - DISC_R <= RING15;

/**
 * 止まったあとの裁き
 * 返り値：{ valid, discs（残る円盤）, holes（20点になった円盤）, removed（反則で取り除く・溝に落ちた円盤の id） }
 *   相手の円盤があるとき：自分の円盤（弾いたものか、それに押されたもの）が相手の円盤に触れなければ反則
 *   相手の円盤がないとき：弾いた円盤か、当てた円盤が、15点の線にかかる所まで入らなければ反則
 *   反則なら、弾いた円盤と、当たった円盤をすべて取り除く（20点に入ったものも数えない）
 */
export function judge(sim) {
    const limit = BOARD_R - DISC_R;
    for (const d of sim.discs) {
        d.vx = 0;
        d.vy = 0;
        // 線にかかったまま止まった円盤も、溝へ
        if (!d.gone && d.x * d.x + d.y * d.y > limit * limit) d.gone = 'ditch';
    }
    const s = sim.shooter;
    const valid = sim.opponentsAtStart
        ? sim.touched
        : sim.discs.some(d => (d === s || d.struck) && d.gone !== 'ditch' && near15(d));
    const foul = (d) => !valid && (d === s || d.struck);
    const discs = [];
    const holes = [];
    const removed = [];
    for (const d of sim.discs) {
        if (foul(d) || d.gone === 'ditch') removed.push({ id: d.id, seat: d.seat, reason: foul(d) ? 'foul' : 'ditch' });
        else if (d.gone === 'hole') holes.push({ id: d.id, seat: d.seat });
        else discs.push({ id: d.id, seat: d.seat, x: clean(d.x), y: clean(d.y) });
    }
    return { valid, discs, holes, removed };
}

// 1打を最後まで計算する。discs は変えない
export function runShot(discs, shot, seat, id) {
    const sim = createSim(discs, shot, seat, id);
    while (sim.step < MAX_STEPS && isMoving(sim)) stepSim(sim);
    return { ...judge(sim), steps: sim.step, touched: sim.touched };
}

// 盤の上の円盤の点（線にかかったら、低い方）
export function discValue(d) {
    const outer = Math.sqrt(d.x * d.x + d.y * d.y) + DISC_R;
    if (outer < RING15) return 15;
    if (outer < RING10) return 10;
    return 5;
}

// 席ごとの点：盤の上の円盤と、20点の穴に入れた数
export function tally(discs, holes) {
    const points = [holes[0] * 20, holes[1] * 20];
    for (const d of discs) points[d.seat] += discValue(d);
    return points;
}
