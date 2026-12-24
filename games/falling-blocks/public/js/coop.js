/**
 * 協力（2人で1つの広い盤を埋める）のルール。DOM に触れない
 *
 * 盤は 14 列 × 20 行。2人のブロックが同時に落ちる。出る順（7 バッグ）・得点・列・レベルは2人で1つ、ホールドは1人ずつ
 * 相手のブロックはすり抜けない。相手の上に乗っただけでは固まらず、相手が動くのを待つ（たがいに引っかかったときは固まる）
 * 出口がふさがれた（出てくる所に固まったブロックがある）ら終わり。2人目（players[1]）は CPU にもできる（game.coop が 'cpu'）
 */

import { createRandom, shuffle } from './random.js';
import { CELLS, KICKS, PIECES, SIZE, cellValue } from './pieces.js';
import {
    CLEAR_POINTS, COMBO_BONUS, COUNTDOWN_FRAMES, HARD_POINT, HIDDEN, LOCK_FRAMES, MAX_LOCK_RESETS, NEXT_COUNT, SOFT_FRAMES, SOFT_POINT,
    SPRINT_LINES, TOTAL, ULTRA_FRAMES, FPS, emptyBoard, gravityFrames, levelOf, normalizeMode
} from './game.js';

export const COOP_COLS = 14;
export const BOT_FRAMES = 10;     // CPU が1回動かすまでのフレーム数
const BOT_GIVE_UP = 8;            // 固まったブロックにはばまれ続けたら、その場で落とす
const BOT_HOME_WEIGHT = 0.2;      // 自分の側から1列離れるごとの減点（相手の邪魔をしにくくする）
const COOP_NEXT = 3;

const emit = (game, event) => { if (typeof game.emit === 'function') game.emit(event); };

// options：coop（'two' か 'cpu'）・countdown・bots（席ごとに CPU が動かすか。試験用）
export function createCoop(seed, mode = 'marathon', options = {}) {
    const coop = options.coop === 'cpu' ? 'cpu' : 'two';
    const bots = options.bots ?? [false, coop === 'cpu'];
    const game = {
        coop,
        seed: seed >>> 0,
        mode: normalizeMode(mode),
        rand: createRandom(seed),
        frame: 0,
        t: 0,
        phase: 'countdown',
        reason: null,
        countdown: options.countdown ?? COUNTDOWN_FRAMES,
        cols: COOP_COLS,
        board: options.board ? options.board.map(row => row.slice()) : emptyBoard(COOP_COLS),
        queue: options.queue ? [...options.queue] : [],
        players: bots.map(bot => ({ piece: null, pending: null, hold: null, holdUsed: false, softDown: false, gravAcc: 0, lockTimer: 0, lockResets: 0, lowest: 0, bot, plan: null, wait: 0, stuck: 0 })),
        score: 0,
        lines: 0,
        level: 1,
        combo: -1,
        maxCombo: 0,
        pieces: 0,
        clears: [0, 0, 0, 0, 0],
        emit: null
    };
    refill(game);
    if (game.countdown <= 0) begin(game);
    return game;
}

function refill(game) {
    while (game.queue.length < NEXT_COUNT + PIECES.length) game.queue.push(...shuffle([...PIECES], game.rand));
}

function begin(game) {
    game.phase = 'play';
    emit(game, { type: 'start' });
    spawn(game, 0);
    spawn(game, 1);
}

export const nextOf = (game) => game.queue.slice(0, COOP_NEXT);

const cellsAt = (piece, dx = 0, dy = 0, rot = piece.rot) => CELLS[piece.type][rot].map(([x, y]) => [piece.x + x + dx, piece.y + y + dy]);

// 盤（固まったブロックと壁）だけで置けるか
function fitsBoard(game, piece, dx = 0, dy = 0, rot = piece.rot) {
    return cellsAt(piece, dx, dy, rot).every(([x, y]) => x >= 0 && x < game.cols && y >= 0 && y < TOTAL && !game.board[y][x]);
}

// 相手のブロックとも重ならないか
function fits(game, p, piece, dx = 0, dy = 0, rot = piece.rot) {
    if (!fitsBoard(game, piece, dx, dy, rot)) return false;
    const other = game.players[1 - p].piece;
    if (!other) return true;
    const taken = new Set(cellsAt(other).map(([x, y]) => `${x},${y}`));
    return cellsAt(piece, dx, dy, rot).every(([x, y]) => !taken.has(`${x},${y}`));
}

function finish(game, phase, reason) {
    game.phase = phase;
    game.reason = reason;
    for (const player of game.players) player.softDown = false;
    emit(game, { type: phase, reason, summary: coopSummary(game) });
}

// 出てくる。固まったブロックでふさがれていたら終わり。相手がいて出られないときは、どくまで待つ
function spawn(game, p, held = null) {
    const player = game.players[p];
    let type = held;
    if (!type) {
        type = game.queue.shift();
        game.pieces++;
    }
    refill(game);
    const piece = { type, rot: 0, x: Math.floor(((p ? 3 : 1) * game.cols) / 4 - SIZE[type] / 2), y: 0 };
    Object.assign(player, { piece: null, pending: null, gravAcc: 0, lockTimer: 0, lockResets: 0, lowest: 0, plan: null, wait: 0, stuck: 0 });
    if (!fitsBoard(game, piece)) return finish(game, 'over', 'blockout');
    if (fits(game, p, piece)) player.piece = piece;
    else player.pending = piece;
}

export function ghostOfCoop(game, p) {
    const { piece } = game.players[p];
    if (!piece) return null;
    let dy = 0;
    while (fitsBoard(game, piece, 0, dy + 1)) dy++;
    return { ...piece, y: piece.y + dy };
}

function lockPiece(game, p) {
    const player = game.players[p];
    const cells = cellsAt(player.piece);
    for (const [x, y] of cells) game.board[y][x] = cellValue(player.piece.type);
    player.piece = null;
    player.holdUsed = false;
    emit(game, { type: 'lock', cells, player: p });
    game.players[1 - p].plan = null;   // 盤が変わったので、CPU は考え直す
    if (cells.every(([, y]) => y < HIDDEN)) return finish(game, 'over', 'lockout');

    const full = [];
    for (let y = 0; y < TOTAL; y++) if (game.board[y].every(Boolean)) full.push(y);
    if (full.length) {
        game.board = [...full.map(() => new Array(game.cols).fill(0)), ...game.board.filter((_, y) => !full.includes(y))];
        game.combo++;
        game.maxCombo = Math.max(game.maxCombo, game.combo);
        const before = game.level;
        const gained = CLEAR_POINTS[full.length] * game.level + (game.combo > 0 ? COMBO_BONUS * game.combo * game.level : 0);
        game.score += gained;
        game.lines += full.length;
        game.clears[full.length]++;
        game.level = levelOf(game.lines);
        emit(game, { type: 'clear', rows: full, count: full.length, combo: game.combo, gained });
        if (game.level > before) emit(game, { type: 'level', level: game.level });
        if (game.mode === 'sprint' && game.lines >= SPRINT_LINES) return finish(game, 'done', 'goal');
        unstick(game, 1 - p);
    } else {
        game.combo = -1;
    }
    spawn(game, p);
}

// 列が下がって相手のブロックに重なったら、近くの空いた所へずらす
function unstick(game, p) {
    const player = game.players[p];
    const { piece } = player;
    if (!piece || fitsBoard(game, piece)) return;
    for (let d = 1; d <= 6; d++) {
        for (const [dx, dy] of [[0, -d], [-d, 0], [d, 0], [0, d]]) {
            if (!fitsBoard(game, piece, dx, dy)) continue;
            piece.x += dx;
            piece.y += dy;
            player.plan = null;
            return;
        }
    }
    player.piece = null;
    spawn(game, p, piece.type);
}

function touchLock(game, p) {
    const player = game.players[p];
    if (!fitsBoard(game, player.piece, 0, 1) && player.lockResets < MAX_LOCK_RESETS) {
        player.lockTimer = 0;
        player.lockResets++;
    }
}

function execute(game, p, command) {
    const player = game.players[p];
    const { piece } = player;
    if (command.type === 'soft') {
        player.softDown = Boolean(command.down);
        return true;
    }
    if (!piece) return false;
    switch (command.type) {
        case 'move': {
            const dir = command.dir < 0 ? -1 : 1;
            if (!fits(game, p, piece, dir, 0)) return false;
            piece.x += dir;
            touchLock(game, p);
            emit(game, { type: 'move', dir });
            return true;
        }
        case 'rotate': {
            const rot = (piece.rot + (command.dir < 0 ? 3 : 1)) % 4;
            for (const [dx, dy] of KICKS) {
                if (!fits(game, p, piece, dx, dy, rot)) continue;
                piece.rot = rot;
                piece.x += dx;
                piece.y += dy;
                touchLock(game, p);
                emit(game, { type: 'rotate', dir: command.dir < 0 ? -1 : 1 });
                return true;
            }
            return false;
        }
        case 'hard': {
            let rows = 0;
            while (fits(game, p, piece, 0, rows + 1)) rows++;
            piece.y += rows;
            game.score += HARD_POINT * rows;
            emit(game, { type: 'hard', rows });
            // 相手の上で止まったときは固めない
            if (!fitsBoard(game, piece, 0, 1)) lockPiece(game, p);
            return true;
        }
        case 'hold': {
            if (player.holdUsed) return false;
            const held = player.hold;
            player.hold = piece.type;
            player.holdUsed = true;
            player.piece = null;
            emit(game, { type: 'hold', held: player.hold });
            spawn(game, p, held);
            return true;
        }
        default:
            return false;
    }
}

export function applyCoop(game, p, command) {
    if (game.phase !== 'play' || !game.players[p]) return false;
    return execute(game, p, command);
}

// ---------- CPU の相棒 ----------

// 盤の形の良し悪し（消える列が多いほど、穴・高さ・でこぼこが少ないほどよい）
function evaluate(game, cells) {
    const filled = game.board.map(row => row.slice());
    for (const [x, y] of cells) filled[y][x] = 1;
    const rows = filled.filter(row => !row.every(Boolean));
    const lines = filled.length - rows.length;
    const heights = [];
    let holes = 0;
    for (let x = 0; x < game.cols; x++) {
        const top = rows.findIndex(row => row[x]);
        heights.push(top < 0 ? 0 : rows.length - top);
        if (top >= 0) for (let y = top + 1; y < rows.length; y++) if (!rows[y][x]) holes++;
    }
    const height = heights.reduce((sum, h) => sum + h, 0);
    const bump = heights.slice(1).reduce((sum, h, i) => sum + Math.abs(h - heights[i]), 0);
    return lines * 7.6 - holes * 3.6 - height * 5.1 / 10 - bump * 1.8 / 10;
}

function planFor(game, p) {
    const { piece } = game.players[p];
    const home = Math.floor(((p ? 3 : 1) * game.cols) / 4) - 1;
    let best = { rot: piece.rot, x: piece.x, score: -Infinity };
    for (let rot = 0; rot < 4; rot++) {
        for (let x = -3; x < game.cols; x++) {
            const at = { ...piece, rot, x };
            if (!fitsBoard(game, at)) continue;
            let dy = 0;
            while (fitsBoard(game, at, 0, dy + 1)) dy++;
            const score = evaluate(game, cellsAt(at, 0, dy)) - Math.abs(x - home) * BOT_HOME_WEIGHT;
            if (score > best.score) best = { rot, x, score };
        }
    }
    return best;
}

function botTick(game, p) {
    const player = game.players[p];
    if (++player.wait < BOT_FRAMES) return;
    player.wait = 0;
    player.plan ??= planFor(game, p);
    const { piece, plan } = player;
    let moved = true;
    if (piece.rot !== plan.rot) moved = execute(game, p, { type: 'rotate', dir: 1 });
    else if (piece.x !== plan.x) moved = execute(game, p, { type: 'move', dir: plan.x - piece.x });
    else execute(game, p, { type: 'hard' });
    // 相手のブロックが邪魔なときは、どくまで待つ
    const waiting = !moved && piece.rot === plan.rot && fitsBoard(game, piece, Math.sign(plan.x - piece.x), 0);
    if (!moved && ++player.stuck >= (waiting ? BOT_GIVE_UP * 4 : BOT_GIVE_UP)) {
        player.stuck = 0;
        execute(game, p, { type: 'hard' });
    }
}

// ---------- 1 フレーム ----------

function fall(game, p) {
    const player = game.players[p];
    if (player.pending) {
        if (!fitsBoard(game, player.pending)) return finish(game, 'over', 'blockout');
        if (fits(game, p, player.pending)) {
            player.piece = player.pending;
            player.pending = null;
        }
        return;
    }
    if (!player.piece) return;
    if (player.bot) botTick(game, p);
    const { piece } = player;
    if (!piece || game.phase !== 'play') return;
    if (!fits(game, p, piece, 0, 1)) {
        const other = game.players[1 - p].piece;
        const tangled = other && fitsBoard(game, piece, 0, 1) && fitsBoard(game, other, 0, 1) && !fits(game, 1 - p, other, 0, 1);
        if (!fitsBoard(game, piece, 0, 1) || tangled) {
            if (++player.lockTimer >= LOCK_FRAMES) lockPiece(game, p);
        } else player.lockTimer = 0;
        return;
    }
    player.lockTimer = 0;
    const interval = player.softDown ? Math.min(SOFT_FRAMES, gravityFrames(game.level)) : gravityFrames(game.level);
    if (++player.gravAcc < interval) return;
    player.gravAcc = 0;
    piece.y++;
    if (piece.y > player.lowest) {
        player.lowest = piece.y;
        player.lockResets = 0;
    }
    if (player.softDown) game.score += SOFT_POINT;
}

export function stepCoop(game) {
    if (game.phase === 'countdown') {
        game.frame++;
        if (--game.countdown <= 0) begin(game);
        return;
    }
    if (game.phase !== 'play') return;
    game.frame++;
    game.t++;
    if (game.mode === 'ultra' && game.t >= ULTRA_FRAMES) return finish(game, 'done', 'time');
    // 下にあるブロックから先に落とす（上のブロックが引っかからないように）
    const order = [0, 1].sort((a, b) => (game.players[b].piece?.y ?? 0) - (game.players[a].piece?.y ?? 0));
    for (const p of order) if (game.phase === 'play') fall(game, p);
}

export function coopSummary(game) {
    return {
        coop: game.coop,
        mode: game.mode,
        score: game.score,
        lines: game.lines,
        level: game.level,
        frames: game.t,
        seconds: game.t / FPS,
        pieces: game.pieces,
        clears: [...game.clears],
        maxCombo: game.maxCombo,
        reason: game.reason,
        cleared: game.phase === 'done' && game.mode === 'sprint'
    };
}
