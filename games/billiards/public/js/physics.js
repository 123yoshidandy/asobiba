/**
 * ビリヤードの物理（DOM に触れない。ブラウザ・サーバー・テストで同じものを使う）
 * - 単位は cm と秒。盤は幅 TABLE_W × 長さ TABLE_H（9フィートの台）。手球・的球とも半径 R、質量は同じ
 * - 固定の時間刻み DT（1/240 秒）で進める。描画の速さには関わらない。足し算・かけ算・割り算・平方根だけを使い
 *   （三角関数は使わない）、どの環境でも同じ入力から同じ結果になる
 * - ボールどうしは反発係数 BALL_E で衝突する（同じ質量なので、中心を結ぶ向きの速さを入れ替える形）
 * - クッションは、ボールの中心が動ける範囲（R の内側）の縁で跳ね返す（反発係数 CUSHION_E）
 * - 転がり摩擦は、速さに比例しない分 FRICTION_C1 と、比例する分 FRICTION_C2 の和で減速する
 * - ポケットは、ボールの中心がポケットの中心から半径 pocket.r の中に入ったら落ちる
 * - 回転は簡略版：手球が最初に的球に当たったとき、そのときの進む向きに沿って、フォロー（前へ）・ドロー（戻る）の速さを足す。
 *   足したあとの運動エネルギーが当たる前より増えないように、足す量を抑える
 */

export const TABLE_W = 127;
export const TABLE_H = 254;
export const R = 2.85;
export const DT = 1 / 240;
export const FRAME_STEPS = 8;                 // 軌道は、8 ステップ（1/30 秒）ごとの位置を残す
export const FRAME_RATE = 240 / FRAME_STEPS;  // 軌道の1秒あたりのコマ数（30）
export const BALL_E = 0.95;
export const CUSHION_E = 0.75;
export const CUSHION_TANGENT = 0.97;          // クッションに当たったとき、沿う向きの速さに掛ける
export const FRICTION_C1 = 22;                // 減速（cm/s²）＝ C1 + C2 × 速さ
export const FRICTION_C2 = 0.32;
export const STOP_SPEED = 3;                  // これより遅くなったら止める（cm/s）
export const MIN_SPEED = 40;
export const MAX_SPEED = 600;
export const SPIN_K = 0.22;                   // フォロー・ドローで足す速さ（当たる前の速さに対する割合）
export const MAX_STEPS = 240 * 45;            // 1打の最長（45 秒）。超えたら、そこで止める
export const BALL_COUNT = 10;                 // ナインボールの球の数（0 = 手球、1〜9 = 的球）。エイトボールは 16

export const HEAD_STRING_Y = TABLE_H * 0.75;  // ブレイクの手球を置ける線（これより下側。手前）
export const HEAD_SPOT = { x: TABLE_W / 2, y: HEAD_STRING_Y };
export const FOOT_SPOT = { x: TABLE_W / 2, y: TABLE_H * 0.25 };

// ポケット（中心と、ボールの中心が入ったら落ちる半径）
export const POCKETS = [
    { x: 0, y: 0, r: 7.2, name: '左上' },
    { x: TABLE_W, y: 0, r: 7.2, name: '右上' },
    { x: 0, y: TABLE_H / 2, r: 6.2, name: '左中' },
    { x: TABLE_W, y: TABLE_H / 2, r: 6.2, name: '右中' },
    { x: 0, y: TABLE_H, r: 7.2, name: '左下' },
    { x: TABLE_W, y: TABLE_H, r: 7.2, name: '右下' }
];

export const speedOf = (power) => MIN_SPEED + (MAX_SPEED - MIN_SPEED) * (clampPower(power) - 1) / 99;
export const clampPower = (power) => Math.max(1, Math.min(100, Math.round(Number(power))));

// 向き（dx, dy）を長さ 1 にそろえる（小数6桁に丸める）
// すでに長さ 1 に近い（丸めた値を、もう一度通す）ときは割らない。記録から再現するとき、同じ値になるようにする（冪等）
export function unit(dx, dy) {
    const n = Math.sqrt(dx * dx + dy * dy);
    if (!(n > 1e-9)) return null;
    const k = Math.abs(n - 1) < 1e-5 ? 1 : n;
    return { dx: Math.round(dx / k * 1e6) / 1e6, dy: Math.round(dy / k * 1e6) / 1e6 };
}

// ボール（{ x, y, out }）の並びの運動エネルギー（質量 1）。テスト用
export const kineticEnergy = (vx, vy) => {
    let sum = 0;
    for (let i = 0; i < vx.length; i++) sum += 0.5 * (vx[i] * vx[i] + vy[i] * vy[i]);
    return sum;
};

/**
 * 1打を最後まで進める
 * balls: [{ x, y, out }]（手球を含む全部の球。0 が手球。この配列は変えない）
 * shot: { dx, dy, power, spin }（dx, dy は長さ 1 の向き）
 * options: { record: 軌道を残す, onStep: (step, state) => void（テスト用） }
 * 返り値: { balls（止まったあとの位置）, firstContact, potted（落ちた順の番号）, steps, track }
 */
export function simulate(balls, shot, { record = false, onStep = null } = {}) {
    const n = balls.length;
    const x = new Float64Array(n);
    const y = new Float64Array(n);
    const vx = new Float64Array(n);
    const vy = new Float64Array(n);
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        x[i] = balls[i].x;
        y[i] = balls[i].y;
        out[i] = balls[i].out ? 1 : 0;
    }
    const speed = speedOf(shot.power);
    if (!out[0]) {
        vx[0] = shot.dx * speed;
        vy[0] = shot.dy * speed;
    }
    let spin = shot.spin === 1 || shot.spin === -1 ? shot.spin : 0;
    let firstContact = null;
    const potted = [];
    const events = [];
    const frames = record ? [] : null;
    const outFrame = new Int32Array(n).fill(-1);
    const pocketOf = new Int8Array(n).fill(-1);
    const pushFrame = () => {
        const f = new Int32Array(n * 2);
        for (let i = 0; i < n; i++) {
            f[i * 2] = Math.round(x[i] * 10);
            f[i * 2 + 1] = Math.round(y[i] * 10);
        }
        frames.push(f);
    };
    const note = (step, kind, strength) => {
        if (!record) return;
        const frame = Math.floor(step / FRAME_STEPS);
        const power = Math.max(1, Math.min(99, Math.round(strength / 6)));
        const last = events.find(e => e[0] === frame && e[1] === kind);
        if (last) last[2] = Math.max(last[2], power);
        else if (events.length < 150) events.push([frame, kind, power]);
    };

    const MIN = R;
    const MAXX = TABLE_W - R;
    const MAXY = TABLE_H - R;
    let step = 0;
    for (; step < MAX_STEPS; step++) {
        if (record && step % FRAME_STEPS === 0) pushFrame();
        let moving = false;
        // 摩擦と移動
        for (let i = 0; i < n; i++) {
            if (out[i]) continue;
            const s2 = vx[i] * vx[i] + vy[i] * vy[i];
            if (s2 === 0) continue;
            const s = Math.sqrt(s2);
            const next = s - (FRICTION_C1 + FRICTION_C2 * s) * DT;
            if (next < STOP_SPEED) {
                vx[i] = 0;
                vy[i] = 0;
                continue;
            }
            const k = next / s;
            vx[i] *= k;
            vy[i] *= k;
            x[i] += vx[i] * DT;
            y[i] += vy[i] * DT;
            moving = true;
        }
        if (!moving) {
            // 動くものがなくなった。直前の摩擦で止まったボールもあるので、この回の終わりにもう一度確かめる
            let any = false;
            for (let i = 0; i < n; i++) if (!out[i] && (vx[i] !== 0 || vy[i] !== 0)) any = true;
            if (!any) {
                step++;
                break;
            }
        }
        // ボールどうしの衝突（番号の小さい順）
        for (let i = 0; i < n; i++) {
            if (out[i]) continue;
            for (let j = i + 1; j < n; j++) {
                if (out[j]) continue;
                if (vx[i] === 0 && vy[i] === 0 && vx[j] === 0 && vy[j] === 0) continue;
                let ddx = x[j] - x[i];
                let ddy = y[j] - y[i];
                const d2 = ddx * ddx + ddy * ddy;
                const min = 2 * R;
                if (d2 >= min * min) continue;
                let d = Math.sqrt(d2);
                if (d < 1e-9) {
                    ddx = 1;
                    ddy = 0;
                    d = 1e-9;
                } else {
                    ddx /= d;
                    ddy /= d;
                }
                // 重なりを半分ずつ離す
                const push = (min - d) / 2;
                x[i] -= ddx * push;
                y[i] -= ddy * push;
                x[j] += ddx * push;
                y[j] += ddy * push;
                const rel = (vx[i] - vx[j]) * ddx + (vy[i] - vy[j]) * ddy; // 近づく速さ
                if (rel <= 0) continue;
                const preKe = vx[i] * vx[i] + vy[i] * vy[i] + vx[j] * vx[j] + vy[j] * vy[j];
                const ux = vx[i];
                const uy = vy[i];
                const J = (1 + BALL_E) / 2 * rel;
                vx[i] -= J * ddx;
                vy[i] -= J * ddy;
                vx[j] += J * ddx;
                vy[j] += J * ddy;
                note(step, 0, rel);
                // 手球が最初に当たった的球
                if (i === 0 && firstContact === null) {
                    firstContact = j;
                    if (spin !== 0) {
                        // 前（フォロー）か後ろ（ドロー）へ、当たる前の進む向きに沿って足す。エネルギーが増える分は抑える
                        let lambda = 1;
                        for (let t = 0; t < 8; t++, lambda /= 2) {
                            const ax = vx[0] + spin * SPIN_K * ux * lambda;
                            const ay = vy[0] + spin * SPIN_K * uy * lambda;
                            const ke = ax * ax + ay * ay + vx[j] * vx[j] + vy[j] * vy[j];
                            if (ke <= preKe) {
                                vx[0] = ax;
                                vy[0] = ay;
                                break;
                            }
                        }
                        spin = 0;
                    }
                }
            }
        }
        // クッション
        for (let i = 0; i < n; i++) {
            if (out[i]) continue;
            if (x[i] < MIN) {
                x[i] = MIN;
                if (vx[i] < 0) { note(step, 1, -vx[i]); vx[i] = -vx[i] * CUSHION_E; vy[i] *= CUSHION_TANGENT; }
            } else if (x[i] > MAXX) {
                x[i] = MAXX;
                if (vx[i] > 0) { note(step, 1, vx[i]); vx[i] = -vx[i] * CUSHION_E; vy[i] *= CUSHION_TANGENT; }
            }
            if (y[i] < MIN) {
                y[i] = MIN;
                if (vy[i] < 0) { note(step, 1, -vy[i]); vy[i] = -vy[i] * CUSHION_E; vx[i] *= CUSHION_TANGENT; }
            } else if (y[i] > MAXY) {
                y[i] = MAXY;
                if (vy[i] > 0) { note(step, 1, vy[i]); vy[i] = -vy[i] * CUSHION_E; vx[i] *= CUSHION_TANGENT; }
            }
        }
        // ポケット
        for (let i = 0; i < n; i++) {
            if (out[i]) continue;
            for (let p = 0; p < POCKETS.length; p++) {
                const P = POCKETS[p];
                const ddx = x[i] - P.x;
                const ddy = y[i] - P.y;
                if (ddx * ddx + ddy * ddy < P.r * P.r) {
                    out[i] = 1;
                    vx[i] = 0;
                    vy[i] = 0;
                    potted.push(i);
                    outFrame[i] = Math.floor((step + 1) / FRAME_STEPS);
                    pocketOf[i] = p;
                    note(step, 2, 300);
                    break;
                }
            }
        }
        if (onStep) onStep(step, { x, y, vx, vy, out });
    }
    // 時間切れ：残った速さは捨てて止める
    for (let i = 0; i < n; i++) {
        vx[i] = 0;
        vy[i] = 0;
    }
    let track = null;
    if (record) {
        if (step % FRAME_STEPS !== 0 || frames.length === 0) pushFrame();
        track = buildTrack(frames, outFrame, pocketOf, events);
    }
    const finalBalls = [];
    for (let i = 0; i < n; i++) finalBalls.push({ id: i, x: Math.round(x[i] * 1000) / 1000, y: Math.round(y[i] * 1000) / 1000, out: !!out[i] });
    return { balls: finalBalls, firstContact, potted, steps: step, track };
}

// 動いたボールの位置の列（0.1cm 単位の整数）を作る。止まったあとのコマは省く
function buildTrack(frames, outFrame, pocketOf, events) {
    const last = frames.length - 1;
    const tracks = [];
    for (let i = 0; i < outFrame.length; i++) {
        let lastChange = 0;
        for (let f = 1; f <= last; f++) {
            if (frames[f][i * 2] !== frames[f - 1][i * 2] || frames[f][i * 2 + 1] !== frames[f - 1][i * 2 + 1]) lastChange = f;
        }
        if (lastChange === 0 && outFrame[i] < 0) continue;
        const p = [];
        for (let f = 0; f <= lastChange; f++) p.push(frames[f][i * 2], frames[f][i * 2 + 1]);
        tracks.push({ id: i, p, out: outFrame[i], pocket: pocketOf[i] });
    }
    return { n: last, tracks, events };
}

// ---- 狙いの計算（CPU と、画面の補助線が使う） ----

// 手球（cx, cy）から向き（dx, dy）へ進んだとき、最初に当たるもの
// ballsHit: 的球 { id, x, y }（手球は含めない）
// 返り値: { kind: 'ball' | 'cushion', t（手球の中心が進む距離）, x, y（そのときの手球の中心）, ball, nx, ny（手球から的球への向き） }
export function traceAim(targets, cx, cy, dx, dy) {
    let best = null;
    for (const b of targets) {
        const fx = b.x - cx;
        const fy = b.y - cy;
        const along = fx * dx + fy * dy;
        if (along <= 0) continue;
        const perp2 = fx * fx + fy * fy - along * along;
        const min = 2 * R;
        if (perp2 >= min * min) continue;
        const t = along - Math.sqrt(min * min - perp2);
        if (t < 0) continue;
        if (!best || t < best.t) best = { kind: 'ball', t, ball: b.id };
    }
    // クッション（ボールの中心が動ける範囲の縁）
    let tw = Infinity;
    if (dx > 1e-9) tw = Math.min(tw, (TABLE_W - R - cx) / dx);
    else if (dx < -1e-9) tw = Math.min(tw, (R - cx) / dx);
    if (dy > 1e-9) tw = Math.min(tw, (TABLE_H - R - cy) / dy);
    else if (dy < -1e-9) tw = Math.min(tw, (R - cy) / dy);
    if (!best || tw < best.t) return { kind: 'cushion', t: Math.max(0, tw), x: cx + dx * Math.max(0, tw), y: cy + dy * Math.max(0, tw), ball: null };
    const hit = targets.find(b => b.id === best.ball);
    const x1 = cx + dx * best.t;
    const y1 = cy + dy * best.t;
    const nx = (hit.x - x1) / (2 * R);
    const ny = (hit.y - y1) / (2 * R);
    return { kind: 'ball', t: best.t, x: x1, y: y1, ball: best.ball, nx, ny };
}

// 当たったあとの向き（回転なし）：的球は中心を結ぶ向き、手球はそれに直角な向き（なければ止まる）
export function afterContact(dx, dy, nx, ny) {
    const dot = dx * nx + dy * ny;
    const tx = dx - dot * nx;
    const ty = dy - dot * ny;
    const tl = Math.sqrt(tx * tx + ty * ty);
    return {
        cut: dot,                                          // 当たる向きと的球の向きの内積（1 に近いほど真っ直ぐ当たる）
        target: { dx: nx, dy: ny, ratio: dot * (1 + BALL_E) / 2 },
        cue: tl > 1e-6 ? { dx: tx / tl, dy: ty / tl, ratio: tl } : null
    };
}

// 点が、置ける範囲に入っているか（盤の中で、ポケットの口の外）
export function inPlayArea(px, py, margin = 0) {
    if (px < R + margin || px > TABLE_W - R - margin || py < R + margin || py > TABLE_H - R - margin) return false;
    for (const P of POCKETS) {
        const ddx = px - P.x;
        const ddy = py - P.y;
        const lim = P.r + 0.5;
        if (ddx * ddx + ddy * ddy < lim * lim) return false;
    }
    return true;
}

// 手球を置けるか。of: 手球以外のボール（{ x, y, out }）
export function canPlaceCue(balls, px, py, { kitchen = false } = {}) {
    if (!Number.isFinite(px) || !Number.isFinite(py) || !inPlayArea(px, py)) return false;
    if (kitchen && py < HEAD_STRING_Y) return false;
    for (let i = 1; i < balls.length; i++) {
        if (balls[i].out) continue;
        const ddx = balls[i].x - px;
        const ddy = balls[i].y - py;
        if (ddx * ddx + ddy * ddy < (2 * R + 0.05) * (2 * R + 0.05)) return false;
    }
    return true;
}
