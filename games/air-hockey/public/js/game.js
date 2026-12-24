/**
 * エアホッケーのルールと物理（決定的）
 * - 60Hz、位置と速さは FP（1024）倍の整数。1フレームを SUBSTEPS に分けて当たりを調べる（すり抜けない）
 * - 入力は「マレットの目標位置」だけ。操作は applyCommand で記録（log）し、replay で同じ試合を再現できる
 * - CPU の席は、step の中で目標位置を決める（操作の記録には残らない。シードとフレーム数から決まる）
 * 席0は台の下、席1は台の上。先に points 点を取った席の勝ち
 * 始める前に選ぶ遊び方：options.pucks = 2（パックが2つ。入れられた方だけが置き直され、もう1つは動き続ける）・options.moving（ゴールの口が左右に動く）
 */

import {
    FP, W, H, TW, TH, R_PUCK, R_MALLET, POST_R, GOAL_L, GOAL_R, MALLET_SPEED, MAX_PUCK, SUBSTEPS,
    MALLET_E, WALL_E, FRICTION_DIV, SERVE_FRAMES, GOAL_FRAMES, STALL_FRAMES,
    malletRange, serveSpot, homeSpot, normalizePoints, goalShift, normalizePucks
} from './table.js';
import { normalizeLevel, cpuThink } from './cpu-player.js';

export { normalizeLevel, normalizePoints, normalizePucks };
export const pucksOf = (game) => (game.puck2 ? [game.puck, game.puck2] : [game.puck]);
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;

const isqrt = (n) => Math.floor(Math.sqrt(n));
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);

export function createGame(players, options = {}) {
    const seed = (options.seed ?? 1) >>> 0;
    const game = {
        players: players.map((p, i) => ({ id: i, name: p.name ?? `P${i + 1}`, isCPU: Boolean(p.isCPU), ...(p.level ? { level: p.level } : {}) })),
        options: {
            seed, points: normalizePoints(options.points), level: normalizeLevel(options.level),
            ...(normalizePucks(options.pucks) === 2 && { pucks: 2 }), ...(options.moving && { moving: true })
        },
        frame: 0,
        phase: 'serve',            // serve（パックを置いて待つ）・play・goal・over
        timer: SERVE_FRAMES,
        scores: [0, 0],
        winner: null,
        serveTo: seed & 1,          // 最初にパックが置かれる側の席
        puck: { x: 0, y: 0, vx: 0, vy: 0 },
        mallets: [0, 1].map(seat => ({ x: homeSpot(seat).x, y: homeSpot(seat).y, tx: homeSpot(seat).x, ty: homeSpot(seat).y, vx: 0, vy: 0 })),
        half: 0,                    // パックがいま居る側（0=下・1=上）
        halfFrames: 0,              // 同じ側にとどまったフレーム数
        events: [],
        eventSeq: 0,
        log: []
    };
    const spot = serveSpot(game.serveTo);
    game.puck.x = spot.x;
    game.puck.y = spot.y;
    game.half = game.serveTo;
    if (game.options.pucks === 2) {
        const other = serveSpot(1 - game.serveTo);
        game.puck2 = { x: other.x, y: other.y, vx: 0, vy: 0, wait: 0, half: 1 - game.serveTo, halfFrames: 0 };
    }
    return game;
}

const pos = (puck) => ({ x: Math.round(puck.x / FP), y: Math.round(puck.y / FP) });

const emit = (game, type, extra = {}) => {
    game.events.push({ seq: ++game.eventSeq, frame: game.frame, type, ...extra });
    if (game.events.length > 24) game.events.shift();
};

// 操作：マレットの目標位置（ユニット。台の座標）。範囲の外は範囲に収める。記録に足す
export function applyCommand(game, command) {
    if (!command || command.type !== 'move' || game.phase === 'over') return false;
    const seat = command.seat;
    if (seat !== 0 && seat !== 1) return false;
    if (!Number.isFinite(command.x) || !Number.isFinite(command.y)) return false;
    const r = malletRange(seat);
    const m = game.mallets[seat];
    const tx = clamp(Math.round(command.x) * FP, r.minX, r.maxX);
    const ty = clamp(Math.round(command.y) * FP, r.minY, r.maxY);
    if (tx === m.tx && ty === m.ty) return true;
    m.tx = tx;
    m.ty = ty;
    const last = game.log[game.log.length - 1];
    const entry = { f: game.frame, seat, x: Math.round(command.x), y: Math.round(command.y) };
    if (last && last.f === entry.f && last.seat === seat) game.log[game.log.length - 1] = entry;
    else game.log.push(entry);
    return true;
}

// 位置を動かして、速さを返す（マレット：目標へ最大 MALLET_SPEED）
function moveMallet(m) {
    const dx = m.tx - m.x;
    const dy = m.ty - m.y;
    const d2 = dx * dx + dy * dy;
    m.sx = m.x;
    m.sy = m.y;
    if (d2 <= MALLET_SPEED * MALLET_SPEED) {
        m.ex = m.tx;
        m.ey = m.ty;
    } else {
        const d = isqrt(d2);
        m.ex = m.x + Math.trunc(dx * MALLET_SPEED / d);
        m.ey = m.y + Math.trunc(dy * MALLET_SPEED / d);
    }
    m.vx = m.ex - m.sx;
    m.vy = m.ey - m.sy;
}

// 円と円（相手は動かない点・または動く円）の反射。puck を押し出し、速さを変える
function bounceOff(puck, cx, cy, cvx, cvy, minD, e) {
    const dx = puck.x - cx;
    const dy = puck.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= minD * minD) return false;
    let d = isqrt(d2);
    let nx = dx;
    let ny = dy;
    if (d === 0) { d = 1; nx = 0; ny = -1; }
    puck.x = cx + Math.trunc(nx * minD / d);
    puck.y = cy + Math.trunc(ny * minD / d);
    const vn = Math.trunc(((puck.vx - cvx) * nx + (puck.vy - cvy) * ny) / d);
    if (vn < 0) {
        const imp = Math.trunc(vn * (100 + e) / 100);
        puck.vx -= Math.trunc(imp * nx / d);
        puck.vy -= Math.trunc(imp * ny / d);
    }
    return true;
}

function capSpeed(puck) {
    const s2 = puck.vx * puck.vx + puck.vy * puck.vy;
    if (s2 > MAX_PUCK * MAX_PUCK) {
        const s = isqrt(s2);
        puck.vx = Math.trunc(puck.vx * MAX_PUCK / s);
        puck.vy = Math.trunc(puck.vy * MAX_PUCK / s);
    }
}

function startServe(game, seat) {
    game.phase = 'serve';
    game.timer = SERVE_FRAMES;
    game.serveTo = seat;
    const spot = serveSpot(seat);
    Object.assign(game.puck, { x: spot.x, y: spot.y, vx: 0, vy: 0 });
    game.half = seat;
    game.halfFrames = 0;
}

function score(game, seat, puck) {
    game.scores[seat]++;
    puck.vx = 0;
    puck.vy = 0;
    emit(game, 'goal', { seat, ...pos(puck) });
    if (game.scores[seat] >= game.options.points) {
        game.phase = 'over';
        game.winner = seat;
        emit(game, 'over', { winner: seat });
    } else if (game.puck2) {
        // パックが2つ：入ったほうだけを、入れられた側に置き直す
        respawn(game, puck, 1 - seat, GOAL_FRAMES);
    } else {
        game.phase = 'goal';
        game.timer = GOAL_FRAMES;
    }
}

// パックを seat の側に置き直し、wait フレームは当たらないようにする（2つのとき）
function respawn(game, puck, seat, wait) {
    const spot = serveSpot(seat);
    Object.assign(puck, { x: spot.x, y: spot.y, vx: 0, vy: 0, wait });
    const track = puck === game.puck ? game : puck;
    track.half = seat;
    track.halfFrames = 0;
}

// パックどうしの当たり（同じ重さ。向き合う速さを入れ替える）
function collidePucks(game, a, b) {
    if (a.wait > 0 || b.wait > 0) return;
    const minD = R_PUCK * 2 * FP;
    let dx = b.x - a.x;
    const dy = b.y - a.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= minD * minD) return;
    let d = isqrt(d2);
    if (d === 0) { d = 1; dx = 1; }
    const push = Math.trunc((minD - d) / 2) + 1;
    const px = Math.trunc(dx * push / d);
    const py = Math.trunc(dy * push / d);
    a.x -= px; a.y -= py;
    b.x += px; b.y += py;
    const vn = Math.trunc(((a.vx - b.vx) * dx + (a.vy - b.vy) * dy) / d);
    if (vn <= 0) return;
    const ix = Math.trunc(vn * dx / d);
    const iy = Math.trunc(vn * dy / d);
    a.vx -= ix; a.vy -= iy;
    b.vx += ix; b.vy += iy;
    emit(game, 'wall', pos(a));
}

// 1フレーム進める
export function step(game) {
    if (game.phase === 'over') return;
    game.frame++;
    game.players.forEach((p, seat) => { if (p.isCPU) cpuThink(game, seat); });
    const [m0, m1] = game.mallets;
    moveMallet(m0);
    moveMallet(m1);

    if (game.phase === 'goal') {
        game.mallets.forEach(m => { m.x = m.ex; m.y = m.ey; });
        if (--game.timer <= 0) startServe(game, 1 - (game.lastScorer ?? 0));
        return;
    }
    const playing = game.phase === 'play';
    if (game.phase === 'serve' && --game.timer <= 0) {
        game.phase = 'play';
        emit(game, 'serve');
    }
    const pucks = pucksOf(game);
    const active = [];
    for (const puck of pucks) {
        if (!playing) break;
        if (puck.wait > 0) {
            if (--puck.wait === 0) emit(game, 'serve');
            continue;
        }
        active.push(puck);
        // 摩擦（わずか）
        puck.vx -= Math.trunc(puck.vx / FRICTION_DIV) + sign(puck.vx);
        puck.vy -= Math.trunc(puck.vy / FRICTION_DIV) + sign(puck.vy);
        if (Math.abs(puck.vx) < 1) puck.vx = 0;
        if (Math.abs(puck.vy) < 1) puck.vy = 0;
    }
    for (let k = 1; k <= SUBSTEPS; k++) {
        for (const m of game.mallets) {
            m.x = m.sx + Math.trunc((m.ex - m.sx) * k / SUBSTEPS);
            m.y = m.sy + Math.trunc((m.ey - m.sy) * k / SUBSTEPS);
        }
        for (const puck of active) {
            if (puck.wait > 0) continue; // この中で入ったパック
            const scorer = movePuck(game, puck);
            if (scorer === null) continue;
            game.lastScorer = scorer;
            score(game, scorer, puck);
            if (game.phase !== 'play') return;
        }
        if (active.length === 2) {
            collidePucks(game, active[0], active[1]);
            active.forEach(capSpeed);
        }
    }
    if (!playing) return;
    // 同じ側に長くとどまったら、その側の席の反則：相手のサーブ
    for (const puck of active) {
        if (puck.wait > 0) continue;
        const track = puck === game.puck ? game : puck;
        const half = puck.y > TH / 2 ? 0 : 1;
        if (half !== track.half) { track.half = half; track.halfFrames = 0; } else if (++track.halfFrames >= STALL_FRAMES) {
            emit(game, 'stall', { seat: half });
            if (game.puck2) respawn(game, puck, 1 - half, SERVE_FRAMES);
            else startServe(game, 1 - half);
        }
    }
}

// パックを1区切りぶん動かし、当たりを調べる。ゴールに入ったら、得点した席を返す
function movePuck(game, puck) {
    const minD = (R_PUCK + R_MALLET) * FP;
    const rP = R_PUCK * FP;
    const postD = (R_PUCK + POST_R) * FP;
    puck.x += Math.trunc(puck.vx / SUBSTEPS);
    puck.y += Math.trunc(puck.vy / SUBSTEPS);
    // マレット
    game.mallets.forEach((m, seat) => {
        if (bounceOff(puck, m.x, m.y, Math.trunc(m.vx), Math.trunc(m.vy), minD, MALLET_E)) {
            capSpeed(puck);
            if (game.lastHitFrame !== game.frame || game.lastHitSeat !== seat) emit(game, 'hit', { ...pos(puck), seat, power: Math.min(100, Math.round(Math.hypot(puck.vx, puck.vy) * 100 / MAX_PUCK)) });
            game.lastHitFrame = game.frame;
            game.lastHitSeat = seat;
        }
    });
    // ゴールの柱
    const shifts = [0, 1].map(end => goalShift(game.frame, end, game.options.moving));
    for (const end of [0, 1]) {
        for (const px of [GOAL_L, GOAL_R]) {
            if (bounceOff(puck, (px + shifts[end]) * FP, end * H * FP, 0, 0, postD, WALL_E)) emit(game, 'wall', pos(puck));
        }
    }
    // 左右の壁
    if (puck.x < rP) { puck.x = rP; if (puck.vx < 0) { puck.vx = -Math.trunc(puck.vx * WALL_E / 100); emit(game, 'wall', pos(puck)); } }
    if (puck.x > TW - rP) { puck.x = TW - rP; if (puck.vx > 0) { puck.vx = -Math.trunc(puck.vx * WALL_E / 100); emit(game, 'wall', pos(puck)); } }
    // 上下の壁（ゴールの口はあく）
    const shift = shifts[puck.y > TH / 2 ? 1 : 0];
    const inMouth = puck.x >= (GOAL_L + shift) * FP && puck.x <= (GOAL_R + shift) * FP;
    if (!inMouth) {
        if (puck.y < rP) { puck.y = rP; if (puck.vy < 0) { puck.vy = -Math.trunc(puck.vy * WALL_E / 100); emit(game, 'wall', pos(puck)); } }
        if (puck.y > TH - rP) { puck.y = TH - rP; if (puck.vy > 0) { puck.vy = -Math.trunc(puck.vy * WALL_E / 100); emit(game, 'wall', pos(puck)); } }
    }
    capSpeed(puck);
    const limit = Math.trunc(rP / 2);
    if (puck.y < -limit) return 0;
    if (puck.y > TH + limit) return 1;
    return null;
}

// フレーム number まで進める（サーバーと画面の予測が使う）。進めた数を返す
export function advanceTo(game, frame, maxSteps = 100000) {
    let n = 0;
    while (game.frame < frame && game.phase !== 'over' && n < maxSteps) { step(game); n++; }
    return n;
}

// 操作の記録から再現する（log は applyCommand が作った { f, seat, x, y } の並び）
export function replay(players, options, log, { frames = null } = {}) {
    const game = createGame(players, options);
    for (const e of log) {
        advanceTo(game, e.f);
        applyCommand(game, { type: 'move', seat: e.seat, x: e.x, y: e.y });
    }
    if (frames !== null) advanceTo(game, frames);
    return game;
}

// 途中の状態の写し（保存・オンラインの画面の予測）。log は含まない
export function snapshot(game) {
    return structuredClone({
        players: game.players, options: game.options, frame: game.frame, phase: game.phase, timer: game.timer,
        scores: game.scores, winner: game.winner, serveTo: game.serveTo, lastScorer: game.lastScorer ?? null,
        puck: game.puck, half: game.half, halfFrames: game.halfFrames, ...(game.puck2 && { puck2: game.puck2 }),
        mallets: game.mallets.map(m => ({ x: m.x, y: m.y, tx: m.tx, ty: m.ty, vx: m.vx, vy: m.vy })),
        eventSeq: game.eventSeq
    });
}

export function fromSnapshot(snap) {
    const game = createGame(snap.players, snap.options);
    const copy = structuredClone(snap);
    Object.assign(game, {
        frame: copy.frame, phase: copy.phase, timer: copy.timer, scores: copy.scores, winner: copy.winner, serveTo: copy.serveTo,
        lastScorer: copy.lastScorer ?? undefined, puck: copy.puck, half: copy.half, halfFrames: copy.halfFrames,
        eventSeq: copy.eventSeq
    });
    game.mallets = copy.mallets;
    if (copy.puck2) game.puck2 = copy.puck2;
    return game;
}

export const isOver = (game) => game.phase === 'over';
export { W, H };
