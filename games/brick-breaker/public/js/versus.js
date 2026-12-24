/**
 * 2人で上下に分かれて打ち返す遊びのルール（DOM に触れない。乱数はシード付き。物理は 1人用と同じ整数）
 *
 * 席 0 は下、席 1 は上のパドル。ボールを自分の側へ逃すとライフが 1 つ減り、先になくなった方の負け。次は逃した側が打ち出す
 * 中央のブロックは、壊すと最後に打った人の点になる。全部壊れたら並べ直す
 * ラリーが続くほどボールは速く、パドルは短くなる（いつかは決着する）
 *   phase：'serve' → 'play' → … → 'over'
 *   操作：{ type: 'aim', who, x }・{ type: 'launch', who }。cpu を指定すると、席 1 は step の中で CPU が動かす
 */

import { BALL_R, BH, BW, DIFFICULTIES, FH, FP, FW, MAX_SPEED, PAD_H, PAD_Y, SUBSTEPS, bounceVector, normalizeDifficulty } from './game.js';
import { createRandom } from './random.js';

export const VERSUS_LIVES = 3;
export const BOARD_TOP = 204;
export const TOP_PAD_Y = FH - PAD_Y - PAD_H;   // 上のパドルの上端（下と対称）
const BOARD = ['.1.1..1.1.', '1111111111', '1111111111', '.1.1..1.1.'];
const CPU_SERVE_FRAMES = 60;

// CPU の強さ。speed は 1 フレームに動ける量、error は狙いのずれ（マス）、see はボールがこの y より上に来てから動く
export const CPU_VERSUS = {
    easy: { label: 'やさしい', speed: 2.2, error: 56, see: 220 },
    normal: { label: 'ふつう', speed: 3.6, error: 40, see: 340 },
    strong: { label: 'つよい', speed: 6, error: 22, see: FH }
};

const emit = (game, event) => { if (typeof game.emit === 'function') game.emit(event); };

const newBoard = () => BOARD.map(row => [...row].map(ch => (ch === '.' ? null : { ch: 'b', hp: 1, max: 1 })));
// 色は行ごと（印が違うので、色だけに頼らない）
const colored = (board) => {
    board.forEach((row, r) => row.forEach(brick => { if (brick) brick.ch = ['g', 'o', 'p', 'b'][r]; }));
    return board;
};

export function createVersus(seed, { difficulty = 'normal', cpu = null } = {}) {
    const level = normalizeDifficulty(difficulty);
    const game = {
        seed: seed >>> 0, difficulty: level, cpu: Object.hasOwn(CPU_VERSUS, cpu) ? cpu : null,
        rand: createRandom(seed), cpuRand: createRandom((seed ^ 0x5f3759df) >>> 0),
        frame: 0, phase: 'serve', winner: null, server: 0, wait: 0,
        paddles: [{ x: FW / 2 }, { x: FW / 2 }],
        lives: [VERSUS_LIVES, VERSUS_LIVES], score: [0, 0],
        board: colored(newBoard()), ball: null, rally: 0, lastHit: 0, offset: 0, emit: null
    };
    placeBall(game);
    return game;
}

export const versusPadWidth = (game) => Math.max(28, DIFFICULTIES[game.difficulty].pad - 2 * Math.floor(game.rally / 3));
const speedOf = (game) => Math.min(MAX_SPEED, Math.floor(DIFFICULTIES[game.difficulty].speed * (1000 + Math.min(game.rally, 100) * 6) / 1000));
const clampX = (game, x) => {
    const half = versusPadWidth(game) / 2;
    return Math.min(FW - half, Math.max(half, x));
};

function placeBall(game) {
    const y = game.server === 0 ? PAD_Y - BALL_R : TOP_PAD_Y + PAD_H + BALL_R;
    game.ball = { x: game.paddles[game.server].x * FP, y: y * FP, vx: 0, vy: 0, s: 0 };
}

export function applyVersus(game, command) {
    if (game.phase === 'over') return false;
    const who = command.who === 1 ? 1 : 0;
    if (command.type === 'aim') {
        const x = Number(command.x);
        if (!Number.isFinite(x) || (who === 1 && game.cpu)) return false;
        game.paddles[who].x = clampX(game, Math.round(x));
        if (game.phase === 'serve') placeBall(game);
        return true;
    }
    if (command.type === 'launch') {
        if (game.phase !== 'serve' || who !== game.server || (who === 1 && game.cpu)) return false;
        launch(game);
        return true;
    }
    return false;
}

function launch(game) {
    const side = game.rand() < 0.5 ? -1 : 1;
    shoot(game, side * 0.25, speedOf(game), game.server);
    game.lastHit = game.server;
    game.phase = 'play';
    cpuAim(game);
    emit(game, { type: 'launch' });
}

// パドル（席）から offset の向きへ打つ
function shoot(game, offset, speed, seat) {
    const { vx, vy } = bounceVector(offset, speed);
    game.ball.vx = vx;
    game.ball.vy = seat === 0 ? vy : -vy;
    game.ball.s = speed;
}

// CPU の狙いのずれは、打ち返されるたびに決め直す
function cpuAim(game) {
    if (!game.cpu) return;
    const { error } = CPU_VERSUS[game.cpu];
    game.offset = (game.cpuRand() * 2 - 1) * error;
}

// ボールが上のパドルの高さに来る x（左右の壁で跳ね返る。ブロックは考えない）
function predictX(game) {
    const b = game.ball;
    if (b.vy >= 0) return b.x / FP;
    const frames = (b.y - (TOP_PAD_Y + PAD_H + BALL_R) * FP) / -b.vy;
    const low = BALL_R;
    const span = FW - BALL_R * 2;
    let x = (b.x + b.vx * frames) / FP - low;
    x = ((x % (span * 2)) + span * 2) % (span * 2);
    return low + (x > span ? span * 2 - x : x);
}

function moveCpu(game) {
    const { speed, see } = CPU_VERSUS[game.cpu];
    const b = game.ball;
    const coming = game.phase === 'play' && b.vy < 0 && b.y / FP < see;
    const target = coming ? predictX(game) + game.offset : FW / 2;
    const paddle = game.paddles[1];
    const d = target - paddle.x;
    paddle.x = clampX(game, paddle.x + Math.max(-speed, Math.min(speed, d)));
}

function hitBricks(game) {
    const b = game.ball;
    const R = BALL_R * FP;
    let best = null;
    game.board.forEach((row, r) => row.forEach((brick, c) => {
        if (!brick) return;
        const left = c * BW * FP;
        const top = (BOARD_TOP + r * BH) * FP;
        const dx = b.x - Math.min(left + BW * FP, Math.max(left, b.x));
        const dy = b.y - Math.min(top + BH * FP, Math.max(top, b.y));
        const d2 = dx * dx + dy * dy;
        if (d2 < R * R && (!best || d2 < best.d2)) best = { r, c, dx, dy, d2 };
    }));
    if (!best) return;
    const { dx, dy } = best;
    if (Math.abs(dx) > Math.abs(dy)) {
        if (b.vx * dx < 0) b.vx = -b.vx;
    } else if (b.vy * dy <= 0) b.vy = -b.vy;
    game.board[best.r][best.c] = null;
    game.score[game.lastHit] += 10;
    emit(game, { type: 'break', x: best.c * BW + BW / 2, y: BOARD_TOP + best.r * BH + BH / 2 });
    if (game.board.every(row => row.every(brick => !brick))) game.board = colored(newBoard());
}

function hitPaddle(game, seat) {
    const b = game.ball;
    const R = BALL_R * FP;
    const down = seat === 0 ? b.vy > 0 : b.vy < 0;
    if (!down) return;
    const face = (seat === 0 ? PAD_Y : TOP_PAD_Y + PAD_H) * FP;
    const reach = seat === 0 ? b.y + R >= face && b.y < face : b.y - R <= face && b.y > face;
    if (!reach) return;
    const half = versusPadWidth(game) * FP / 2;
    const center = game.paddles[seat].x * FP;
    if (b.x < center - half - R || b.x > center + half + R) return;
    game.rally++;
    shoot(game, (b.x - center) / (half + R), speedOf(game), seat);
    b.y = seat === 0 ? face - R : face + R;
    game.lastHit = seat;
    if (seat === 0) cpuAim(game);
    emit(game, { type: 'paddle' });
}

function miss(game, seat) {
    game.lives[seat]--;
    game.rally = 0;
    emit(game, { type: 'miss', seat });
    if (game.lives[seat] <= 0) {
        game.phase = 'over';
        game.winner = 1 - seat;
        emit(game, { type: 'over' });
        return;
    }
    game.server = seat;
    game.phase = 'serve';
    game.wait = 0;
    placeBall(game);
}

export function stepVersus(game) {
    if (game.phase === 'over') return;
    game.frame++;
    if (game.cpu) moveCpu(game);
    if (game.phase === 'serve') {
        placeBall(game);
        if (game.cpu && game.server === 1 && ++game.wait >= CPU_SERVE_FRAMES) launch(game);
        return;
    }
    const b = game.ball;
    const R = BALL_R * FP;
    for (let i = 0; i < SUBSTEPS && game.phase === 'play'; i++) {
        b.x += b.vx;
        b.y += b.vy;
        if (b.x < R && b.vx < 0) { b.x = R; b.vx = -b.vx; emit(game, { type: 'wall' }); }
        else if (b.x > FW * FP - R && b.vx > 0) { b.x = FW * FP - R; b.vx = -b.vx; emit(game, { type: 'wall' }); }
        hitBricks(game);
        // 横にばかり進まないように、上下の速さを残す
        const least = Math.round(b.s / 4);
        if (Math.abs(b.vy) < least) b.vy = (b.vy < 0 ? -1 : 1) * least;
        hitPaddle(game, 0);
        hitPaddle(game, 1);
        if (b.y - R > FH * FP) miss(game, 0);
        else if (b.y + R < 0) miss(game, 1);
    }
}
