/**
 * ブロック崩しのルール（DOM に触れない。乱数はシード付きの 1 本だけ。物理は整数だけ）
 *
 * 盤は 360 × 480。位置は 1/256 マスの整数（FP）で持ち、ボールの速さも整数（1 サブステップあたり）。
 * 1 フレーム（60 分の 1 秒）を SUBSTEPS 回に分けて動かすので、ボールは 1 回に 2 マス足らずしか進まず、ブロックをすり抜けない。
 * 角度は整数の表（DIR）から引くので、三角関数を使わず、どの端末でも同じ結果になる。
 * 操作は applyCommand で入れた時刻（フレーム）といっしょに game.log に残る。replay(seed, difficulty, log, { stage }) で同じ結果を作り直せる
 *
 *   difficulty：'easy'・'normal'・'hard'（ボールの速さ・パドルの幅・ライフ・アイテムの出やすさ）
 *   phase：'serve'（ボールがパドルにのっている）→ 'play' → 'clear'（ステージクリア。少し待って次へ）→ … → 'won'（全ステージ）か 'over'（ライフがなくなった）
 *   操作：{ type: 'aim', x }（パドルの真ん中の位置）・{ type: 'launch' }
 *   長くブロックに当たらないときは、次にパドルか壁に当たるところで、横の向きを少しずらす（速さは変えない）
 *   できごと（game.emit が設定されていれば呼ぶ。音・光り用）：launch・wall・paddle・hit・break・wallhit・item・drop・split・life-lost・clear・stage・over・won
 */

import { createRandom } from './random.js';
import { COLS, LEVELS, STAGES, boardOf, countBreakable, normalizeStage } from './levels.js';

export { COLS, STAGES };
export const FW = 360;
export const FH = 480;
export const FP = 256;                 // 1 マスの細かさ（位置は 1/256 マスの整数）
export const BW = 36;                  // ブロックの幅
export const BH = 18;                  // ブロックの高さ
export const TOP = 54;                 // 1 行目のブロックの上端
export const BALL_R = 6;
export const PAD_Y = 448;              // パドルの上端
export const PAD_H = 12;
export const FPS = 60;
export const SUBSTEPS = 4;
export const MAX_BALLS = 6;
export const MAX_LIVES = 6;
export const ITEM_W = 28;
export const ITEM_H = 14;
export const ITEM_SPEED = 2 * FP;      // アイテムの落ちる速さ（1 フレームあたり）
export const WIDE_FRAMES = 20 * FPS;   // パドルが長くなっている間
export const WIDE_RATIO = 1.5;
export const SLOW_FRAMES = 12 * FPS;   // ボールが遅くなっている間
export const SLOW_NUM = 7;             // 遅いときは 7/10 の速さ
export const SLOW_DEN = 10;
export const CLEAR_FRAMES = 110;       // ステージクリアのあと、次を始めるまで
export const IDLE_FRAMES = 12 * FPS;   // ブロックに当たらないまま続いたら、次にパドルか壁に当たるときに、ボールの向きを少しずらす
export const MAX_SPEED = 460;

// 難しさ。speed はボールの速さ（1 サブステップに進む量。FP が 1 マス。1 フレームだと 4 倍）、pad はパドルの幅、drop はブロックを壊したときにアイテムが出る確率
export const DIFFICULTIES = {
    easy: { label: 'やさしい', note: 'ボールがゆっくり・パドルが広い・ライフ 5', speed: 230, pad: 96, lives: 5, drop: 0.28 },
    normal: { label: 'ふつう', note: 'はじめての人も、なれた人も', speed: 282, pad: 72, lives: 3, drop: 0.2 },
    hard: { label: 'むずかしい', note: 'ボールが速く、パドルがせまい', speed: 333, pad: 56, lives: 3, drop: 0.15 }
};
export const DIFFICULTY_IDS = Object.keys(DIFFICULTIES);
export const normalizeDifficulty = (id) => (DIFFICULTY_IDS.includes(id) ? id : 'normal');

// 得点
export const HIT_POINTS = 5;                       // 壊れなかった 1 回の当たり
export const BRICK_POINTS = { 1: 10, 2: 30, 3: 60 }; // 壊したブロック（もとの耐久ごと）
export const ITEM_POINTS = 50;
export const CLEAR_BONUS = 300;                    // ステージクリア：300 + 100 × ライフ
export const LIFE_BONUS = 100;
export const COMBO_STEP = 3;                       // パドルに戻らないまま 3 つ当たるごとに倍率が 1 上がる（最大 4 倍）
export const COMBO_MAX = 4;

// アイテム（壊したブロックから落ちてくる。パドルで取ると効く）
export const ITEMS = {
    wide: { label: 'のびる', note: 'パドルが長くなる（20 秒）', weight: 30 },
    multi: { label: '3つ', note: 'ボールが 3 つに分かれる', weight: 25 },
    slow: { label: 'おそい', note: 'ボールが遅くなる（12 秒）', weight: 25 },
    life: { label: 'ライフ', note: 'ライフが 1 つ増える', weight: 10 }
};
export const ITEM_IDS = Object.keys(ITEMS);

// 角度の表。パドルのどこに当たったか（左端から右端を 17 に分ける）で、真上から ±60° まで 7.5° ごと。1024 倍の整数
const SIN = [0, 134, 265, 392, 512, 623, 724, 812, 887];
const COS = [1024, 1015, 989, 946, 887, 812, 724, 623, 512];
const SPLIT_SIN = 392;                 // 22.5°（ボールが分かれるときの開き）
const SPLIT_COS = 946;

const ACTIVE = new Set(['serve', 'play', 'clear']);
export const isOver = (game) => game.phase === 'over' || game.phase === 'won';

const emit = (game, event) => { if (typeof game.emit === 'function') game.emit(event); };

// ---------- 作る ----------

// パドルの幅（のびているとき 1.5 倍）
export const paddleWidth = (game) => Math.round(DIFFICULTIES[game.difficulty].pad * (game.wide > 0 ? WIDE_RATIO : 1));
const halfWidth = (game) => paddleWidth(game) / 2;
const clampPaddle = (game, x) => Math.min(FW - halfWidth(game), Math.max(halfWidth(game), Math.round(x)));

// ボールが今の速さ（ブロックに当たるほど少し速く、遅くなる間は遅く）
export function targetSpeed(game) {
    const base = DIFFICULTIES[game.difficulty].speed;
    let speed = Math.floor(base * (1000 + Math.min(game.hits, 80) * 3) / 1000);
    if (game.slow > 0) speed = Math.floor(speed * SLOW_NUM / SLOW_DEN);
    return Math.min(MAX_SPEED, speed);
}

const stuckBall = (game) => ({ x: game.paddle.x * FP, y: (PAD_Y - BALL_R) * FP, vx: 0, vy: 0, s: 0, stuck: true, lost: false });

/**
 * ゲームを作る
 *   options.stage：始めるステージ（1〜3）。options.rows：ステージの形を差し替える（テスト・遊び方の図）。options.lives：ライフ
 *   options.balls：はじめのボール（{ x, y, vx, vy }。x・y は 1/256 マスの整数）を渡すと、すぐ遊べる状態（phase 'play'）になる
 */
export function createGame(seed, difficulty = 'normal', options = {}) {
    const level = normalizeDifficulty(difficulty);
    const settings = DIFFICULTIES[level];
    const game = {
        seed: seed >>> 0,
        difficulty: level,
        rand: createRandom(seed),
        frame: 0,
        t: 0,                 // 遊んでいるフレーム（ボールを打ち出してから）
        phase: 'serve',
        reason: null,         // 終わった理由：'lives'（ライフがなくなった）・'all'（全ステージ）
        stage: 1,
        startStage: normalizeStage(options.stage ?? 1),
        board: [],
        remaining: 0,         // 壊せるブロックの残り
        paddle: { x: FW / 2 },
        balls: [],
        items: [],
        lives: options.lives ?? settings.lives,
        score: 0,
        hits: 0,              // このステージで、ブロックに当たった回数（多いほどボールが速くなる）
        combo: 0,             // パドルに戻らないまま、ブロックに当たった回数
        maxCombo: 0,
        wide: 0,
        slow: 0,
        idle: 0,
        clearTimer: 0,
        broken: 0,            // 壊したブロックの数
        caught: 0,            // 取ったアイテムの数
        stagesCleared: 0,
        log: [],
        emit: null
    };
    loadStage(game, game.startStage, options.rows);
    if (options.paddleX !== undefined) game.paddle.x = clampPaddle(game, options.paddleX);
    if (options.balls) {
        game.balls = options.balls.map(b => ({ vx: 0, vy: 0, stuck: false, lost: false, ...b, s: b.s ?? Math.round(Math.hypot(b.vx, b.vy)) }));
        game.phase = 'play';
    } else syncStuck(game);
    return game;
}

// ステージを読み込んで、ボールをパドルにのせる
function loadStage(game, stage, rows = null) {
    game.stage = stage;
    game.board = boardOf(rows ?? LEVELS[stage - 1].rows);
    game.remaining = countBreakable(game.board);
    game.hits = 0;
    game.combo = 0;
    game.wide = 0;
    game.slow = 0;
    game.idle = 0;
    game.items = [];
    game.paddle.x = clampPaddle(game, game.paddle.x);
    game.balls = [stuckBall(game)];
    game.phase = 'serve';
    emit(game, { type: 'stage', stage });
}

// パドルにのっているボールを、パドルの上に置く
function syncStuck(game) {
    for (const b of game.balls) {
        if (!b.stuck) continue;
        b.x = game.paddle.x * FP;
        b.y = (PAD_Y - BALL_R) * FP;
    }
}

// ---------- 速さと向き ----------

// 表の向き（idx 0〜16。8 が真上、小さいほど左）に、速さ s で進ませる
function aim(ball, idx, s) {
    const k = Math.abs(idx - 8);
    const sign = idx < 8 ? -1 : 1;
    ball.vx = sign * Math.round(s * SIN[k] / 1024);
    ball.vy = -Math.round(s * COS[k] / 1024);
    ball.s = s;
}

// パドルのどこに当たったか（offset：-1 が左端、0 が真ん中、1 が右端）で決まる、跳ね返る向き（速さ speed の整数の vx・vy）。遊び方の図が使う
export function bounceVector(offset, speed = 1024) {
    const idx = Math.min(16, Math.max(0, Math.round(8 * offset) + 8));
    const b = {};
    aim(b, idx, speed);
    return { vx: b.vx, vy: b.vy };
}

// 向きはそのまま、速さだけを s にする
function rescale(ball, s) {
    if (ball.s > 0) {
        ball.vx = Math.round(ball.vx * s / ball.s);
        ball.vy = Math.round(ball.vy * s / ball.s);
    }
    ball.s = s;
}

// 横にばかり進んで、上下に動かなくならないようにする
function keepVertical(ball) {
    const least = Math.round(ball.s / 8);
    if (Math.abs(ball.vy) < least) ball.vy = (ball.vy < 0 ? -1 : 1) * least;
}

// 予約した「ずらし」（ball.nudge：-1 か 1）を、跳ね返った直後に入れる。飛んでいる途中では曲げない。速さ（ベクトルの長さ）は変えない
// keepSide：壁で跳ね返ったときは、横の向きを裏返さない（壁のほうへ戻さない）
function applyNudge(ball, keepSide) {
    if (!ball.nudge) return;
    let shift = Math.round(ball.s / 6) * ball.nudge;
    delete ball.nudge;
    const next = ball.vx + shift;
    if (Math.abs(next) < Math.abs(shift) / 2 || (keepSide && next * ball.vx < 0)) shift = -shift; // ほぼ真上になる向きも避ける
    const vx = ball.vx + shift;
    const square = ball.vx * ball.vx + ball.vy * ball.vy;
    ball.vy = Math.round(ball.vy * Math.sqrt(square / (vx * vx + ball.vy * ball.vy)));
    keepVertical(ball);
    ball.vx = Math.sign(vx) * Math.round(Math.sqrt(Math.max(0, square - ball.vy * ball.vy)));
}

// ---------- 操作 ----------

function execute(game, command) {
    switch (command.type) {
        case 'aim': {
            const x = Number(command.x);
            if (!Number.isFinite(x)) return false;
            const next = clampPaddle(game, x);
            if (next === game.paddle.x) return false;
            game.paddle.x = next;
            syncStuck(game);
            return true;
        }
        case 'launch': {
            if (game.phase !== 'serve') return false;
            const side = game.rand() < 0.5 ? -1 : 1;     // 打ち出す向き（左右どちらかへ 15°）
            const s = targetSpeed(game);
            for (const b of game.balls) {
                if (!b.stuck) continue;
                b.stuck = false;
                aim(b, 8 + side * 2, s);
            }
            game.phase = 'play';
            emit(game, { type: 'launch' });
            return true;
        }
        default:
            return false;
    }
}

/**
 * 操作を入れる。効いたときだけ true を返し、game.log に残す
 */
export function applyCommand(game, command) {
    if (!ACTIVE.has(game.phase)) return false;
    // 位置は整数にして残す（記録が小さくなり、再現も同じ）
    const entry = command.type === 'aim' && Number.isFinite(Number(command.x)) ? { ...command, x: Math.round(Number(command.x)) } : command;
    const ok = execute(game, entry);
    if (ok) game.log.push({ t: game.frame, ...entry });
    return ok;
}

// ---------- ブロックとの当たり ----------

// ブロックに当たったとき。当たったブロックの位置を (row, col) で返す
function damage(game, row, col) {
    const brick = game.board[row][col];
    const x = col * BW + BW / 2;
    const y = TOP + row * BH + BH / 2;
    if (brick.wall) {
        emit(game, { type: 'wallhit', x, y });
        return;
    }
    game.idle = 0;
    game.hits++;
    const multiplier = Math.min(COMBO_MAX, 1 + Math.floor(game.combo / COMBO_STEP));
    game.combo++;
    game.maxCombo = Math.max(game.maxCombo, game.combo);
    brick.hp--;
    if (brick.hp > 0) {
        game.score += HIT_POINTS * multiplier;
        emit(game, { type: 'hit', x, y, hp: brick.hp, row, col, combo: game.combo });
        return;
    }
    game.score += BRICK_POINTS[brick.max] * multiplier;
    game.board[row][col] = null;
    game.remaining--;
    game.broken++;
    emit(game, { type: 'break', x, y, ch: brick.ch, max: brick.max, row, col, combo: game.combo, multiplier });
    // アイテム：出るかどうか → 出るなら何か、の順に乱数を引く
    if (game.rand() < DIFFICULTIES[game.difficulty].drop) {
        const kind = pickItem(game);
        game.items.push({ kind, x: (col * BW + BW / 2) * FP, y: (TOP + row * BH + BH / 2) * FP });
        emit(game, { type: 'drop', kind });
    }
    if (game.remaining <= 0) clearStage(game);
}

function pickItem(game) {
    const total = ITEM_IDS.reduce((sum, id) => sum + ITEMS[id].weight, 0);
    let roll = Math.floor(game.rand() * total);
    for (const id of ITEM_IDS) {
        roll -= ITEMS[id].weight;
        if (roll < 0) return id;
    }
    return ITEM_IDS[0];
}

// ボールが当たっているブロックのうち、いちばん近いものを 1 つ選び、跳ね返す
function hitBricks(game, b) {
    const R = BALL_R * FP;
    const bw = BW * FP;
    const bh = BH * FP;
    const top0 = TOP * FP;
    const c0 = Math.max(0, Math.floor((b.x - R) / bw));
    const c1 = Math.min(COLS - 1, Math.floor((b.x + R) / bw));
    const r0 = Math.max(0, Math.floor((b.y - R - top0) / bh));
    const r1 = Math.min(game.board.length - 1, Math.floor((b.y + R - top0) / bh));
    let best = null;
    for (let row = r0; row <= r1; row++) {
        for (let col = c0; col <= c1; col++) {
            if (!game.board[row][col]) continue;
            const left = col * bw;
            const top = top0 + row * bh;
            const px = Math.min(left + bw, Math.max(left, b.x));
            const py = Math.min(top + bh, Math.max(top, b.y));
            const dx = b.x - px;
            const dy = b.y - py;
            const d2 = dx * dx + dy * dy;
            if (d2 >= R * R) continue;
            if (!best || d2 < best.d2) best = { row, col, dx, dy, d2, left, top };
        }
    }
    if (!best) return;
    const { dx, dy } = best;
    if (dx === 0 && dy === 0) {
        // 中に入ってしまった（ふつうは起きない）：上へ押し返す
        if (b.vy > 0) b.vy = -b.vy;
        damage(game, best.row, best.col);
        return;
    }
    if (dx === 0) {
        // 上か下の面
        if (b.vy * dy >= 0) return;                      // もう離れていく
        b.vy = -b.vy;
        b.y = dy > 0 ? best.top + bh + R : best.top - R;
    } else if (dy === 0) {
        // 左か右の面
        if (b.vx * dx >= 0) return;
        b.vx = -b.vx;
        b.x = dx > 0 ? best.left + bw + R : best.left - R;
    } else {
        // 角：角から中心への向きを法線にして跳ね返す
        const dot = b.vx * dx + b.vy * dy;
        if (dot >= 0) return;
        const n2 = dx * dx + dy * dy;
        b.vx -= Math.round(2 * dot * dx / n2);
        b.vy -= Math.round(2 * dot * dy / n2);
    }
    keepVertical(b);
    if (game.board[best.row][best.col].wall) applyNudge(b, true);
    damage(game, best.row, best.col);
}

// ---------- パドルとの当たり ----------

function hitPaddle(game, b) {
    if (b.vy <= 0) return;
    const R = BALL_R * FP;
    const top = PAD_Y * FP;
    if (b.y + R < top || b.y >= top) return;
    const half = halfWidth(game) * FP;
    const center = game.paddle.x * FP;
    if (b.x < center - half - R || b.x > center + half + R) return;
    const idx = Math.min(16, Math.max(0, Math.round(8 * (b.x - center) / (half + R)) + 8));
    aim(b, idx, targetSpeed(game));
    b.y = top - R;
    applyNudge(b, false);
    game.combo = 0;
    emit(game, { type: 'paddle', offset: (idx - 8) / 8 });
}

// ---------- 動かす ----------

function moveBall(game, b) {
    const R = BALL_R * FP;
    b.x += b.vx;
    b.y += b.vy;
    if (b.x < R) {
        b.x = R;
        if (b.vx < 0) { b.vx = -b.vx; applyNudge(b, true); emit(game, { type: 'wall' }); }
    } else if (b.x > FW * FP - R) {
        b.x = FW * FP - R;
        if (b.vx > 0) { b.vx = -b.vx; applyNudge(b, true); emit(game, { type: 'wall' }); }
    }
    if (b.y < R) {
        b.y = R;
        if (b.vy < 0) { b.vy = -b.vy; keepVertical(b); applyNudge(b, true); emit(game, { type: 'wall' }); }
    }
    hitBricks(game, b);
    if (game.phase !== 'play') return;
    hitPaddle(game, b);
    if (b.y - R > FH * FP) b.lost = true;
}

// ボールが 3 つに分かれる（今のボール 1 つにつき、左右に 22.5° ずつ開いた 2 つを足す。全部で MAX_BALLS まで）
function split(game) {
    const added = [];
    for (const b of game.balls) {
        if (b.stuck) continue;
        for (const sign of [-1, 1]) {
            if (game.balls.length + added.length >= MAX_BALLS) break;
            const vx = Math.round((b.vx * SPLIT_COS - sign * b.vy * SPLIT_SIN) / 1024);
            const vy = Math.round((b.vy * SPLIT_COS + sign * b.vx * SPLIT_SIN) / 1024);
            const copy = { ...b, vx, vy };
            keepVertical(copy);
            added.push(copy);
        }
    }
    game.balls.push(...added);
    emit(game, { type: 'split', count: added.length });
}

function collect(game, item) {
    game.score += ITEM_POINTS;
    game.caught++;
    switch (item.kind) {
        case 'wide':
            game.wide = WIDE_FRAMES;
            game.paddle.x = clampPaddle(game, game.paddle.x);
            break;
        case 'slow':
            game.slow = SLOW_FRAMES;
            break;
        case 'multi':
            split(game);
            break;
        case 'life':
            game.lives = Math.min(MAX_LIVES, game.lives + 1);
            break;
        default:
    }
    emit(game, { type: 'item', kind: item.kind });
}

function stepItems(game) {
    const half = halfWidth(game) + ITEM_W / 2;
    const kept = [];
    for (const item of game.items) {
        item.y += ITEM_SPEED;
        const near = Math.abs(item.x - game.paddle.x * FP) <= half * FP
            && item.y + (ITEM_H / 2) * FP >= PAD_Y * FP
            && item.y - (ITEM_H / 2) * FP <= (PAD_Y + PAD_H) * FP;
        if (near) collect(game, item);
        else if (item.y < (FH + ITEM_H) * FP) kept.push(item);
    }
    game.items = kept;
}

function clearStage(game) {
    game.phase = 'clear';
    game.clearTimer = CLEAR_FRAMES;
    game.stagesCleared++;
    game.items = [];
    const bonus = CLEAR_BONUS + LIFE_BONUS * game.lives;
    game.score += bonus;
    emit(game, { type: 'clear', stage: game.stage, bonus });
}

function loseLife(game) {
    game.lives--;
    game.items = [];
    game.wide = 0;
    game.slow = 0;
    game.combo = 0;
    emit(game, { type: 'life-lost', lives: game.lives });
    if (game.lives <= 0) {
        game.lives = 0;
        game.balls = [];
        game.phase = 'over';
        game.reason = 'lives';
        emit(game, { type: 'over' });
        return;
    }
    game.balls = [stuckBall(game)];
    game.phase = 'serve';
}

// ---------- 1 フレーム ----------

export function step(game) {
    if (!ACTIVE.has(game.phase)) return;
    game.frame++;
    if (game.phase === 'serve') {
        syncStuck(game);
        return;
    }
    if (game.phase === 'clear') {
        game.clearTimer--;
        if (game.clearTimer <= 0) {
            if (game.stage >= STAGES) {
                game.phase = 'won';
                game.reason = 'all';
                game.balls = [];
                emit(game, { type: 'won' });
            } else loadStage(game, game.stage + 1);
        }
        return;
    }
    game.t++;
    game.idle++;
    if (game.wide > 0) game.wide--;
    if (game.slow > 0) game.slow--;
    if (game.idle >= IDLE_FRAMES) {
        // 長くブロックに当たらないとき：次にパドルか壁に当たるところで、ボールの横の向きをずらす（どちらへかは、ここで決める）
        game.idle = 0;
        for (const b of game.balls) b.nudge = game.rand() < 0.5 ? -1 : 1;
    }
    const speed = targetSpeed(game);
    for (const b of game.balls) if (b.s !== speed) rescale(b, speed);
    for (let i = 0; i < SUBSTEPS && game.phase === 'play'; i++) {
        for (const b of game.balls) if (!b.lost && game.phase === 'play') moveBall(game, b);
    }
    if (game.phase !== 'play') return;
    stepItems(game);
    if (game.phase !== 'play') return;
    game.balls = game.balls.filter(b => !b.lost);
    if (!game.balls.length) loseLife(game);
}

/**
 * 記録から同じ局面を作り直す。log は applyCommand が残したもの
 * options.stage：始めたステージ。options.maxFrames：このフレームまで進める（省くと、終わるまで）
 */
export function replay(seed, difficulty, log, options = {}) {
    const game = createGame(seed, difficulty, options);
    const limit = options.maxFrames ?? 60 * 60 * 60;
    let index = 0;
    for (;;) {
        while (index < log.length && log[index].t <= game.frame) {
            const { t, ...command } = log[index++];
            applyCommand(game, command);
        }
        if (isOver(game) || game.frame >= limit) break;
        step(game);
    }
    return game;
}

// 結果（画面の結果・記録に使う）
export function summary(game) {
    return {
        difficulty: game.difficulty,
        startStage: game.startStage,
        stage: game.stage,
        cleared: game.stagesCleared,
        reached: game.startStage - 1 + game.stagesCleared,   // どこまでのステージをクリアしたか
        won: game.phase === 'won',
        score: game.score,
        lives: game.lives,
        frames: game.t,
        seconds: game.t / FPS,
        broken: game.broken,
        caught: game.caught,
        maxCombo: game.maxCombo,
        reason: game.reason
    };
}

export { LEVELS };
