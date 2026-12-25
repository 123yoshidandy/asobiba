/**
 * カーリングの物理（DOM に依存しない。ブラウザ・サーバー・テストで同じものを使う）
 * - 長さはメートル。氷のシートは、手前（投げる所）が y = 0、奥へ y が増える。x は左右（投げる人から見て右が +）
 * - 固定の時間刻み（STEP = 1/120 秒）で進める。描画の速さには依存しない
 * - 計算に使うのは + - * / と sqrt だけ（sin・cos・hypot は環境で最後の桁が違うことがあるので使わない）。
 *   同じ入力からは、どの環境でも同じ結果になる（サーバーが計算した結果を、端末が同じ計算でなぞれる）
 * - 力：氷の摩擦（速さが一定の割合で落ちる）、カール（横向きの力。投げた石だけ）、石どうしの衝突（運動量を保ち、反発する）
 * - スイープ：投げた石の摩擦とカールを減らす（時間の上限つき）。いつ掃いたかは「ステップの区間」の並びで記録する
 */

// ---- シートの寸法（ゲームの都合で、本物より短く縮めてある） ----
export const STEP = 1 / 120;          // 1ステップの秒数
export const SHEET_W = 4.75;          // シートの幅
export const START_X = SHEET_W / 2;   // 投げ出す位置
export const START_Y = 0;
export const STONE_R = 0.2;           // 石の半径
export const HOG_Y = 4.0;             // ホッグライン（石が全部越えなければ除外）
export const TEE_X = SHEET_W / 2;     // ハウスの中心（ボタン）
export const TEE_Y = 10.4;
export const HOUSE_R = 1.83;          // ハウス（いちばん外の円）の半径
export const RINGS = [0.15, 0.61, 1.22, 1.83]; // ボタン・4フット・8フット・12フットの円
export const BACK_Y = TEE_Y + HOUSE_R; // バックライン（石が全部越えたら除外）

// ---- 力の大きさ ----
export const FRICTION = 0.5;          // 氷の摩擦：1秒に速さが 0.5m/s 落ちる
export const CURL = 0.08;            // カール：横向きの加速（m/s²）。摩擦より小さいので、石は必ず止まる
export const SWEEP_FRICTION = 0.55;   // スイープ中は、摩擦がこの倍率になる
export const SWEEP_CURL = 0.35;       // スイープ中は、カールがこの倍率になる
export const RESTITUTION = 0.9;       // 石どうしの反発係数
export const STOP_SPEED = 0.03;       // これより遅くなったら止まる
export const MAX_STEPS = 3600;        // 1投のステップの上限（30秒）。超えたら強制的に止める
export const SWEEP_BUDGET = 360;      // 1投で掃ける長さ（ステップ。3秒）
export const MAX_SWEEP_RUNS = 60;     // 掃く区間の数の上限

// ---- 操作の値と、石の速さ ----
export const AIM_SLOPE = 0.16;        // aim が 1 のときの、進行方向に対する横の傾き
export const V_MIN = 1.8;
export const V_MAX = 7;
export const speedOf = (power) => V_MIN + (V_MAX - V_MIN) * power * power;

export const STONES_PER_TEAM = 4;
export const THROWS_PER_END = STONES_PER_TEAM * 2;

const MIN_DIST = STONE_R * 2;
const MIN_DIST2 = MIN_DIST * MIN_DIST;

const moving = (s) => s.vx !== 0 || s.vy !== 0;
const speedSq = (s) => s.vx * s.vx + s.vy * s.vy;

// ---- 操作（throw）の値を確かめて、整える ----

const round4 = (v) => Math.round(v * 10000) / 10000;

// command: { aim: -1〜1, power: 0〜1, curl: 'in' | 'out', sweeps: [[開始ステップ, 終了ステップ], ...] }
// 正しければ { shot }、誤りなら { error }
export function normalizeShot(command) {
    if (!command || typeof command !== 'object') return { error: '投げ方が正しくありません' };
    const { aim, power, curl } = command;
    if (typeof aim !== 'number' || !Number.isFinite(aim) || aim < -1 || aim > 1) return { error: '向きが正しくありません' };
    if (typeof power !== 'number' || !Number.isFinite(power) || power < 0 || power > 1) return { error: '強さが正しくありません' };
    if (curl !== 'in' && curl !== 'out') return { error: 'カールが正しくありません' };
    const sweeps = command.sweeps ?? [];
    if (!Array.isArray(sweeps) || sweeps.length > MAX_SWEEP_RUNS) return { error: 'スイープの記録が正しくありません' };
    let last = 0;
    const runs = [];
    for (const run of sweeps) {
        if (!Array.isArray(run) || run.length !== 2) return { error: 'スイープの記録が正しくありません' };
        const [a, b] = run;
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < last || b <= a || b > MAX_STEPS) {
            return { error: 'スイープの記録が正しくありません' };
        }
        runs.push([a, b]);
        last = b;
    }
    return { shot: { aim: round4(aim), power: round4(power), curl, sweeps: runs } };
}

// ---- シミュレーション ----

// stones: [{ id, seat, x, y }]（止まっている石）に、投げる石（thrownId・seat）を足して始める
export function createSim(stones, shot, seat, thrownId) {
    const list = stones.map(s => ({ id: s.id, seat: s.seat, x: s.x, y: s.y, vx: 0, vy: 0, curl: 0, out: null }));
    const slope = shot.aim * AIM_SLOPE;
    const vy = speedOf(shot.power) / Math.sqrt(1 + slope * slope);
    const thrown = {
        id: thrownId, seat, x: START_X, y: START_Y, vx: slope * vy, vy,
        curl: shot.curl === 'out' ? -1 : 1, out: null
    };
    list.push(thrown);
    return { stones: list, thrown, step: 0, sweepUsed: 0, sweeps: [], sweeping: false, impact: 0, hits: [] };
}

// 動いている石があるか
export const isMoving = (sim) => sim.stones.some(s => !s.out && moving(s));

// 1ステップ進める。wantSweep：掃いているか。上限を超えたぶんと、止まった石へは効かない
// sim.sweeps には、実際に効いた区間が記録される。sim.impact は、このステップの衝突の強さ（なければ 0）
export function stepSim(sim, wantSweep = false) {
    const th = sim.thrown;
    let sweeping = false;
    if (wantSweep && !th.out && moving(th) && sim.sweepUsed < SWEEP_BUDGET) {
        sweeping = true;
        sim.sweepUsed++;
        const last = sim.sweeps[sim.sweeps.length - 1];
        if (last && last[1] === sim.step) last[1] = sim.step + 1;
        else sim.sweeps.push([sim.step, sim.step + 1]);
    }
    sim.sweeping = sweeping;
    sim.impact = 0;
    sim.hits.length = 0;

    for (const s of sim.stones) {
        if (s.out || !moving(s)) continue;
        const swept = sweeping && s === th;
        // 横向きの力（カール）を足してから、摩擦で速さを落とす（カールは摩擦より小さいので、速さは必ず減る）
        if (s.curl) s.vx += s.curl * CURL * (swept ? SWEEP_CURL : 1) * STEP;
        const speed = Math.sqrt(speedSq(s));
        const next = speed - FRICTION * (swept ? SWEEP_FRICTION : 1) * STEP;
        if (next < STOP_SPEED) {
            s.vx = 0;
            s.vy = 0;
        } else {
            const k = next / speed;
            s.vx *= k;
            s.vy *= k;
            s.x += s.vx * STEP;
            s.y += s.vy * STEP;
        }
    }

    collide(sim);

    // 外へ出た石は、その場で除外する（サイドラインに触れる・バックラインを全部越える）
    for (const s of sim.stones) {
        if (s.out) continue;
        if (s.x - STONE_R < 0 || s.x + STONE_R > SHEET_W) out(s, 'side');
        else if (s.y - STONE_R > BACK_Y) out(s, 'back');
    }
    sim.step++;
}

function out(stone, reason) {
    stone.out = reason;
    stone.vx = 0;
    stone.vy = 0;
}

// 石どうしの衝突：同じ重さ。近づいているときだけ、反発係数 RESTITUTION で弾く（運動量は保つ）
function collide(sim) {
    const list = sim.stones;
    for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (a.out) continue;
        for (let j = i + 1; j < list.length; j++) {
            const b = list[j];
            if (b.out || (!moving(a) && !moving(b))) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const d2 = dx * dx + dy * dy;
            if (d2 >= MIN_DIST2) continue;
            const d = Math.sqrt(d2);
            const nx = d > 1e-9 ? dx / d : 0;
            const ny = d > 1e-9 ? dy / d : 1;
            // めり込みを半分ずつ戻す
            const push = (MIN_DIST - d) / 2;
            a.x -= nx * push;
            a.y -= ny * push;
            b.x += nx * push;
            b.y += ny * push;
            const approach = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
            if (approach < 0) {
                const j2 = -(1 + RESTITUTION) * approach / 2;
                a.vx -= j2 * nx;
                a.vy -= j2 * ny;
                b.vx += j2 * nx;
                b.vy += j2 * ny;
                a.curl = 0;
                b.curl = 0;
                sim.impact = Math.max(sim.impact, j2);
                sim.hits.push([a.id, b.id]);
            }
        }
    }
}

// 全部止まったあとの処理：ホッグラインを全部越えていない石を除外する
export function settle(sim) {
    for (const s of sim.stones) {
        s.vx = 0;
        s.vy = 0;
        if (!s.out && s.y - STONE_R < HOG_Y) s.out = 'hog';
    }
}

// 掃く区間 sweeps のうち、step を含むか（step は増える順に呼ぶ。pointer で位置を覚えて速くする）
export function sweepAt(sweeps, step, cursor = { i: 0 }) {
    while (cursor.i < sweeps.length && sweeps[cursor.i][1] <= step) cursor.i++;
    return cursor.i < sweeps.length && sweeps[cursor.i][0] <= step;
}

// 止まったあとの、シートに残っている石 [{ id, seat, x, y }] と、除外された石 [{ id, seat, reason }]
export const resting = (sim) => sim.stones.filter(s => !s.out).map(s => ({ id: s.id, seat: s.seat, x: s.x, y: s.y }));
export const outsOf = (sim) => sim.stones.filter(s => s.out).map(s => ({ id: s.id, seat: s.seat, reason: s.out }));

// 1投を最後まで計算する（サーバー・CPU・テスト用）。stones は変えない
// 返り値：{ stones: 残った石 [{ id, seat, x, y }], outs: [{ id, seat, reason }], steps, thrown: 投げた石の最後の姿（除外でも）, sim }
export function runThrow(stones, shot, seat, thrownId, { keepSim = false } = {}) {
    const sim = createSim(stones, shot, seat, thrownId);
    const cursor = { i: 0 };
    while (sim.step < MAX_STEPS && isMoving(sim)) stepSim(sim, sweepAt(shot.sweeps, sim.step, cursor));
    settle(sim);
    const result = {
        stones: resting(sim),
        outs: outsOf(sim),
        steps: sim.step,
        thrown: { id: thrownId, seat, x: sim.thrown.x, y: sim.thrown.y, out: sim.thrown.out }
    };
    if (keepSim) result.sim = sim;
    return result;
}

// 動いているすべての石の運動エネルギー（質量 1。テスト用）
export const kineticEnergy = (sim) => sim.stones.reduce((sum, s) => sum + (s.out ? 0 : speedSq(s) / 2), 0);

// ---- ミックスダブルス（置き石と、はじき出しの制限） ----

export const DOUBLES_THROWS = 3;   // 1チームが投げる数（置き石 1 個と合わせて 4 個）
export const PROTECTED_THROWS = 3; // エンドの最初の 3 投は、石を外へ出せない

// エンドの初めに置く石。hammer は後攻の席。power は 'none' か、パワープレーの 'left'・'right'
// ふつうは中心線に、後攻の石をボタンの後ろ（後ろの端が4フットの円の後ろに接する）、先攻の石をその手前（ガード）に置く。パワープレーは、両方を横へ寄せる
export function placedStones(hammer, power, firstId) {
    const side = power === 'left' ? -1 : power === 'right' ? 1 : 0;
    return [
        { id: firstId, seat: 1 - hammer, x: TEE_X + side * 0.8, y: 7 },
        { id: firstId + 1, seat: hammer, x: TEE_X + side * 1.2, y: side ? TEE_Y - STONE_R : TEE_Y + RINGS[1] - STONE_R }
    ];
}

// 制限の間に、ほかの石を外へ出したら、投げた石を取り除き、石を投げる前に戻す
export function applyProtect(before, result, seat, thrownId) {
    if (!result.outs.some(o => o.id !== thrownId)) return result;
    return {
        ...result,
        stones: before.map(s => ({ id: s.id, seat: s.seat, x: s.x, y: s.y })),
        outs: [{ id: thrownId, seat, reason: 'protect' }],
        thrown: { ...result.thrown, out: 'protect' }
    };
}

// ---- ハウスと得点 ----

// ボタン（ハウスの中心）までの距離
export const distanceToTee = (s) => {
    const dx = s.x - TEE_X;
    const dy = s.y - TEE_Y;
    return Math.sqrt(dx * dx + dy * dy);
};

// 石がハウスに入っているか（石の一部でも円にかかればよい）
export const inHouse = (s) => distanceToTee(s) <= HOUSE_R + STONE_R;

// そのエンドの得点：ボタンにいちばん近い石のチームが、相手のいちばん近い石より近い石の数だけ得る
// ハウスに石がなければ得点なし。いちばん近い石が同じ距離なら得点なし（距離の同じ石は、まず起きない）
// 返り値：{ seat: 得点した席（なければ null）, points, nearest: [席ごとの、ハウスのなかの最短距離（なければ null）] }
// ids は、得点に数える石の id（画面で輪を付ける）
export function scoreEnd(stones) {
    const dist = [[], []];
    for (const s of stones) {
        if (inHouse(s)) dist[s.seat].push({ d: distanceToTee(s), id: s.id });
    }
    dist[0].sort((a, b) => a.d - b.d);
    dist[1].sort((a, b) => a.d - b.d);
    const nearest = dist.map(list => (list.length ? list[0].d : null));
    if (nearest[0] === null && nearest[1] === null) return { seat: null, points: 0, nearest, ids: [] };
    let seat;
    if (nearest[1] === null) seat = 0;
    else if (nearest[0] === null) seat = 1;
    else if (Math.abs(nearest[0] - nearest[1]) < 1e-9) return { seat: null, points: 0, nearest, ids: [] };
    else seat = nearest[0] < nearest[1] ? 0 : 1;
    const rival = nearest[1 - seat];
    const counted = dist[seat].filter(e => rival === null || e.d < rival - 1e-9);
    return { seat, points: counted.length, nearest, ids: counted.map(e => e.id) };
}
