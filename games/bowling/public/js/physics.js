/**
 * ボールとピンの物理（DOM に触れない。乱数は、投げるごとに渡される noise から作る）
 *
 * 単位はメートル・秒。レーンの上から見た 2 次元で、x が右、y が奥（手前のファウルラインが y = 0、1番ピンが y = LANE_L）。
 * 固定の時間刻み（DT = 1/120 秒）を、さらに SUBSTEPS に分けて進める。描画の速さには依存しない。
 * 1 回の細かい刻みの移動は、ピンの半径より十分に小さい（速さの上限 MAX_SPEED で、通り抜けを防ぐ）。
 *
 *   ボール：まっすぐ進み、ひねり（hook：-1〜+1）で、レーンの奥の半分から横へ曲がる（横向きの加速）
 *           レーンの縁を越えたらガター（溝）に落ち、そのまま奥まで転がる（ピンには当たらない）
 *   ピン  ：円として扱い、ボールや別のピンと弾み合う（質量と反発の簡単な式）。強く当たると倒れ、倒れたあとも滑って、
 *           ほかのピンを倒す。レーンの外やピットに出たピンは「流れた」（倒れたものとして数える）
 *   ピンの倒れやすさと、当たったあとの飛ぶ向きのぶれは、noise から作ったシード付きの乱数で決める（同じ入力は同じ結果）
 */

import { createRandom } from './random.js';

export const DT = 1 / 120;
export const SUBSTEPS = 4;
export const MAX_STEPS = 120 * 9;       // 1 投で進める上限（9 秒）。これを超えたら止める

export const LANE_W = 1.05;             // レーンの幅
export const LANE_L = 18.3;             // ファウルラインから 1 番ピンまで
export const GUTTER_W = 0.235;          // ガターの幅
export const GUTTER_X = LANE_W / 2 + 0.12; // ガターに落ちたボールの中心の位置（外側のピンに当たらない）
export const PIT_Y = LANE_L + 0.95;     // この先はピット
export const BALL_R = 0.108;
export const PIN_R = 0.06;              // 立っているピンの半径
export const PIN_LYING_R = 0.085;       // 倒れたピンの半径（横たわった分、広く当たる）

export const X_RANGE = 0.45;            // 投げ始める位置の左右の限度
export const ANGLE_RANGE = 0.07;        // 投げる角度の限度（ラジアン。0.07 で、1番ピンの前で約 1.3m 横にずれる）
export const SPEED_MIN = 5.5;           // 投げる強さ 0 のボールの速さ（m/s）
export const SPEED_MAX = 10;            // 投げる強さ 1 のボールの速さ

const MAX_SPEED = 14;                   // ボール・ピンの速さの上限
const HOOK_ACC = 0.5;                   // ひねり 1 のときの、横向きの加速（m/s²）
const HOOK_START = 5;                   // ここから曲がり始める（オイルが切れるところ）
const HOOK_RANGE = 8;                   // ここまでかけて、曲がりが最大になる
const BALL_DRAG = 0.02;                 // 1 秒あたりに減る速さの割合
const BALL_MASS = 6;
const PIN_MASS = 1.5;

// ボールとピンの大きさと重さ。candle はキャンドルピン（手に乗る小さい球と、細い円柱のピン）
export const KINDS = {
    ten: { ballR: BALL_R, ballMass: BALL_MASS, pinR: PIN_R, lyingR: PIN_LYING_R, pinMass: PIN_MASS },
    candle: { ballR: 0.062, ballMass: 1.6, pinR: 0.037, lyingR: 0.075, pinMass: 1.1 },
    nine: { ballR: BALL_R, ballMass: BALL_MASS, pinR: PIN_R, lyingR: PIN_LYING_R, pinMass: PIN_MASS } // ナインピン：球とピンは10本と同じ
};
const BALL_PIN_E = 0.6;                 // 反発係数
const PIN_PIN_E = 0.5;
const STAND_FRICTION = 6;               // 立ったまま押されたピンの減速（m/s²）
const LYING_FRICTION = 3;               // 倒れたピンの減速
const REST_SPEED = 0.05;                // これより遅ければ止まる
const FALL_BALL_SPEED = 0.5;            // ボールが当たって、これより速い（法線方向の）ピンは倒れる
const FALL_PIN_SPEED = 0.7;             // ピンどうしのとき、倒れる速さの基準（ピンごとに 0.7〜1.2 倍にぶれる）
const TURN_JITTER = 0.5;                // 当たったあとの飛ぶ向きのぶれ（ラジアンの幅）

// ピンの並び（0〜9 が 1〜10 番）。1 番が頭、手前から 1・2 3・4 5 6・7 8 9 10 の三角形
const PIN_GAP = 0.3048;
const ROW_GAP = PIN_GAP * Math.sqrt(3) / 2;
export const PIN_LAYOUT = [];
for (let row = 0; row < 4; row++) {
    for (let j = 0; j <= row; j++) PIN_LAYOUT.push({ x: (j - row / 2) * PIN_GAP, y: LANE_L + row * ROW_GAP });
}
export const PIN_COUNT = PIN_LAYOUT.length;

// ナインピンの並び：正方形を角が手前になるように置いた、ひし形（手前から 1・2・3・2・1 本）。真ん中（4 番）が赤いピン
export const NINE_LAYOUT = [1, 2, 3, 2, 1].flatMap((n, row) => Array.from({ length: n }, (_, j) => ({ x: (j - (n - 1) / 2) * PIN_GAP * Math.SQRT2, y: LANE_L + row * PIN_GAP / Math.SQRT2 })));
export const RED_PIN = 4;
export const layoutOf = (kind) => (kind === 'nine' ? NINE_LAYOUT : PIN_LAYOUT);

// ピンの状態
export const ABSENT = 0;   // はじめから倒れている（置かれていない）
export const STAND = 1;    // 立っている
export const LYING = 2;    // 倒れて、レーンの上にある
export const GONE = 3;     // 倒れて、レーンの外かピットに出た

export const ALL_STANDING = (1 << PIN_COUNT) - 1;
export const ALL_NINE = (1 << NINE_LAYOUT.length) - 1;
export const allOf = (kind) => (kind === 'nine' ? ALL_NINE : ALL_STANDING);

// 立っているピンの印（ビット）。0 番が最下位ビット
export const maskOf = (standing) => standing.reduce((m, on, i) => (on ? m | (1 << i) : m), 0);
export const listOf = (mask) => Array.from({ length: PIN_COUNT }, (_, i) => Boolean(mask & (1 << i)));
export const countOf = (mask) => { let n = 0; for (let m = mask; m; m &= m - 1) n++; return n; };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = (v, fallback) => (Number.isFinite(v) ? v : fallback);

// 投げ方を、決まった範囲と細かさにそろえる（記録に入れる形）
export function normalizeParams(raw = {}) {
    const round = (v) => Math.round(v * 10000) / 10000;
    return {
        x: round(clamp(finite(raw.x, 0), -X_RANGE, X_RANGE)),
        angle: round(clamp(finite(raw.angle, 0), -ANGLE_RANGE, ANGLE_RANGE)),
        power: round(clamp(finite(raw.power, 0.6), 0, 1)),
        hook: round(clamp(finite(raw.hook, 0), -1, 1))
    };
}

export const speedOf = (power) => SPEED_MIN + (SPEED_MAX - SPEED_MIN) * power;

const smooth = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };

/**
 * 1 投のシミュレーション
 *   standing：立っているピンの印（ビット）、params：投げ方（normalizeParams を通したもの）、noise：乱数の元（32 ビットの整数）
 *   step() で 1 刻み（DT）進める。done が true になったら終わり
 *   ball：{ x, y, vx, vy, gutter, gone }、pins：[{ x, y, vx, vy, state, angle }]
 */
// wood は、前の投球で倒れてレーンに残ったピン [番号, x, y, 向き]（キャンドルピンだけ）
export function createSim({ standing, params, noise, kind = 'ten', wood = [] }) {
    const { ballR, ballMass, pinR, lyingR, pinMass } = KINDS[kind] ?? KINDS.ten;
    const random = createRandom(noise >>> 0);
    const p = normalizeParams(params);
    const speed = speedOf(p.power);
    const ball = {
        x: p.x, y: 0,
        vx: speed * Math.sin(p.angle), vy: speed * Math.cos(p.angle),
        gutter: false, gone: false
    };
    const pins = layoutOf(kind).map((spot, i) => ({
        x: spot.x, y: spot.y, vx: 0, vy: 0,
        state: standing & (1 << i) ? STAND : ABSENT,
        angle: 0,
        // 倒れやすさ（ピンどうしの当たり）。立っているかどうかによらず、10 本分を決まった順に引く
        limit: FALL_PIN_SPEED * (1 + 0.7 * random())
    }));
    for (const [i, x, y, angle] of wood) Object.assign(pins[i], { x, y, angle, state: LYING });
    const sim = { ball, pins, steps: 0, done: false, hook: p.hook, standing, step, finish };

    function topple(pin) {
        pin.state = LYING;
        pin.angle = Math.atan2(pin.vy, pin.vx);
    }

    // 当たったあとの速さを、少し回す
    function jitter(pin) {
        const turn = (random() - 0.5) * TURN_JITTER;
        const c = Math.cos(turn);
        const s = Math.sin(turn);
        const vx = pin.vx * c - pin.vy * s;
        pin.vy = pin.vx * s + pin.vy * c;
        pin.vx = vx;
    }

    function hitBallPin(pin) {
        const rsum = ballR + (pin.state === STAND ? pinR : lyingR);
        const dx = pin.x - ball.x;
        const dy = pin.y - ball.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rsum * rsum) return;
        const d = Math.sqrt(d2) || 1e-6;
        const nx = dx / d;
        const ny = dy / d;
        // めり込みを、質量の逆の比で押し戻す
        const push = rsum - d;
        pin.x += nx * push * (ballMass / (ballMass + pinMass));
        pin.y += ny * push * (ballMass / (ballMass + pinMass));
        ball.x -= nx * push * (pinMass / (ballMass + pinMass));
        ball.y -= ny * push * (pinMass / (ballMass + pinMass));
        const vn = (pin.vx - ball.vx) * nx + (pin.vy - ball.vy) * ny;
        if (vn >= 0) return;
        const j = -(1 + BALL_PIN_E) * vn / (1 / ballMass + 1 / pinMass);
        ball.vx -= j / ballMass * nx;
        ball.vy -= j / ballMass * ny;
        pin.vx += j / pinMass * nx;
        pin.vy += j / pinMass * ny;
        if (pin.state === STAND && -vn > FALL_BALL_SPEED) {
            jitter(pin);
            topple(pin);
        }
    }

    function hitPinPin(a, b) {
        const ra = a.state === STAND ? pinR : lyingR;
        const rb = b.state === STAND ? pinR : lyingR;
        const rsum = ra + rb;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rsum * rsum) return;
        const d = Math.sqrt(d2) || 1e-6;
        const nx = dx / d;
        const ny = dy / d;
        const push = (rsum - d) / 2;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (vn >= 0) return;
        const j = -(1 + PIN_PIN_E) * vn / 2; // 質量が同じ：1/m + 1/m = 2/m、m は消える
        a.vx -= j * nx; a.vy -= j * ny;
        b.vx += j * nx; b.vy += j * ny;
        const hit = -vn;
        if (a.state === STAND && hit > a.limit) { jitter(a); topple(a); }
        if (b.state === STAND && hit > b.limit) { jitter(b); topple(b); }
    }

    function substep(h) {
        if (!ball.gone) {
            if (!ball.gutter) {
                ball.vx += p.hook * HOOK_ACC * smooth((ball.y - HOOK_START) / HOOK_RANGE) * h;
                const slow = 1 - BALL_DRAG * h;
                ball.vx *= slow;
                ball.vy *= slow;
            }
            ball.x += ball.vx * h;
            ball.y += ball.vy * h;
            if (!ball.gutter && Math.abs(ball.x) > LANE_W / 2) {
                ball.gutter = true;
                ball.x = Math.sign(ball.x) * GUTTER_X;
                ball.vx = 0;
            }
            if (ball.y > PIT_Y) {
                ball.gone = true;
                ball.vx = 0;
                ball.vy = 0;
            }
        }
        // ピンは、ボールが近づくか、どれかが動いているときだけ見る
        let moving = false;
        for (const pin of pins) {
            if (pin.state !== STAND && pin.state !== LYING) continue;
            const v = Math.hypot(pin.vx, pin.vy);
            if (v === 0) continue;
            moving = true;
            const friction = pin.state === STAND ? STAND_FRICTION : LYING_FRICTION;
            const next = v - friction * h;
            if (next < REST_SPEED) {
                pin.vx = 0;
                pin.vy = 0;
                continue;
            }
            const scale = next / v;
            pin.vx *= scale;
            pin.vy *= scale;
            pin.x += pin.vx * h;
            pin.y += pin.vy * h;
        }
        const near = !ball.gone && !ball.gutter && ball.y > LANE_L - 0.4;
        if (!near && !moving) return;
        if (near) {
            for (const pin of pins) {
                if (pin.state === STAND || pin.state === LYING) hitBallPin(pin);
            }
        }
        for (let i = 0; i < pins.length; i++) {
            const a = pins[i];
            if (a.state !== STAND && a.state !== LYING) continue;
            for (let k = i + 1; k < pins.length; k++) {
                const b = pins[k];
                if (b.state !== STAND && b.state !== LYING) continue;
                if (a.vx === 0 && a.vy === 0 && b.vx === 0 && b.vy === 0) continue;
                hitPinPin(a, b);
            }
        }
        // 速さの上限と、レーンの外・ピットに出たピン
        for (const pin of pins) {
            if (pin.state !== STAND && pin.state !== LYING) continue;
            const v = Math.hypot(pin.vx, pin.vy);
            if (v > MAX_SPEED) { pin.vx *= MAX_SPEED / v; pin.vy *= MAX_SPEED / v; }
            if (pin.y > PIT_Y || Math.abs(pin.x) > LANE_W / 2 + 0.02 || pin.y < LANE_L - 2) {
                pin.state = GONE;
                pin.vx = 0;
                pin.vy = 0;
            }
        }
        if (ball.vx * ball.vx + ball.vy * ball.vy > MAX_SPEED * MAX_SPEED) {
            const v = Math.hypot(ball.vx, ball.vy);
            ball.vx *= MAX_SPEED / v;
            ball.vy *= MAX_SPEED / v;
        }
    }

    // 終わりの判定：ボールが止まり（ピットに入った）、ピンがすべて止まった
    function settled() {
        const ballDone = ball.gone || Math.hypot(ball.vx, ball.vy) < REST_SPEED;
        return ballDone && pins.every(pin => (pin.state !== STAND && pin.state !== LYING) || (pin.vx === 0 && pin.vy === 0));
    }

    function step() {
        if (sim.done) return false;
        const h = DT / SUBSTEPS;
        for (let i = 0; i < SUBSTEPS; i++) substep(h);
        sim.steps++;
        if (settled() || sim.steps >= MAX_STEPS) finish();
        return !sim.done;
    }

    // 残りを止めて、終わりにする
    function finish() {
        sim.done = true;
        for (const pin of pins) {
            pin.vx = 0;
            pin.vy = 0;
        }
        ball.vx = 0;
        ball.vy = 0;
    }

    return sim;
}

// 倒れたピン（投げる前に立っていて、今は倒れているか流れたもの）の印
export function downMask(sim) {
    let mask = 0;
    sim.pins.forEach((pin, i) => {
        if (sim.standing & (1 << i) && (pin.state === LYING || pin.state === GONE)) mask |= 1 << i;
    });
    return mask;
}

// 動きを記録せずに最後まで進める。{ down（倒れたピンの印）, count, gutter, steps }
export function simulateThrow(input) {
    const sim = createSim(input);
    while (sim.step());
    const down = downMask(sim);
    return { down, count: countOf(down), gutter: sim.ball.gutter, steps: sim.steps, ...(input.kind === 'candle' ? { wood: woodOf(sim) } : {}) };
}

// キャンドルピンの「デッドウッドの線」（1番ピンの 24 インチ手前）。ここに触れるか、手前にある倒れたピンは片付ける
export const DEAD_WOOD_Y = LANE_L - 0.61;

// レーンの上に残った倒れたピン。送っても変わらないように、丸めて -0 をなくす
export function woodOf(sim) {
    const round = (v) => Math.round(v * 1000) / 1000 || 0;
    return sim.pins.flatMap((pin, i) => (pin.state === LYING && pin.y - KINDS.candle.lyingR > DEAD_WOOD_Y ? [[i, round(pin.x), round(pin.y), round(pin.angle)]] : []));
}

// 動きを 1 刻みずつ記録して、最後まで進める（画面の再生用）
// frames[k] = [ボール x, y, gone(0/1), ピンごとの x, y, state, angle]（10 本。ナインピンは 9 本）
export function recordThrow(input) {
    const sim = createSim(input);
    const frames = [];
    const snapshot = () => {
        const f = [sim.ball.x, sim.ball.y, sim.ball.gone ? 1 : 0];
        for (const pin of sim.pins) f.push(pin.x, pin.y, pin.state, pin.angle);
        frames.push(f);
    };
    snapshot();
    while (sim.step()) snapshot();
    snapshot();
    const down = downMask(sim);
    return { frames, down, count: countOf(down), gutter: sim.ball.gutter, steps: sim.steps };
}

// ボールだけの道筋（ピンに当たらないとき）：y が LANE_L に着いたときの x と、そこまでの点の列。狙いの計算と、狙いの線に使う
export function ballPath({ params, until = LANE_L, every = 0.5 }) {
    const p = normalizeParams(params);
    const speed = speedOf(p.power);
    let x = p.x;
    let y = 0;
    let vx = speed * Math.sin(p.angle);
    let vy = speed * Math.cos(p.angle);
    const h = DT / SUBSTEPS;
    const points = [[x, y]];
    let nextMark = every;
    while (y < until) {
        vx += p.hook * HOOK_ACC * smooth((y - HOOK_START) / HOOK_RANGE) * h;
        const slow = 1 - BALL_DRAG * h;
        vx *= slow;
        vy *= slow;
        x += vx * h;
        y += vy * h;
        if (Math.abs(x) > LANE_W / 2) {
            points.push([Math.sign(x) * LANE_W / 2, y]);
            return { x: Math.sign(x) * GUTTER_X, gutter: true, points };
        }
        if (y >= nextMark) {
            points.push([x, y]);
            nextMark += every;
        }
    }
    points.push([x, y]);
    return { x, gutter: false, points };
}

// 1 番ピンの位置（y = LANE_L）で、ボールが x = target を通る角度を、二分法で求める（ひねり・強さ・投げ始めの位置は決めたまま）
export function solveAngle({ x, hook = 0, power = 0.6, target }) {
    let lo = -ANGLE_RANGE;
    let hi = ANGLE_RANGE;
    for (let i = 0; i < 18; i++) {
        const mid = (lo + hi) / 2;
        const path = ballPath({ params: { x, angle: mid, power, hook }, every: 100 });
        // 角度が大きいほど、右（x が大きい側）に着く。ガターは、行き過ぎた側として扱う
        if (path.x < target) lo = mid; else hi = mid;
    }
    return clamp((lo + hi) / 2, -ANGLE_RANGE, ANGLE_RANGE);
}
