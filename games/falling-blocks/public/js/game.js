/**
 * 落ちものブロックのルール（DOM に触れない。乱数はシード付きの 1 本だけ）
 *
 * 盤は 10 列 × 20 行。上に、ブロックが出てくる見えない 2 行（出口）がある。時間は 60 分の 1 秒の「フレーム」で進み、
 * 操作は applyCommand で入れた時刻（フレーム）といっしょに game.log に残る。replay(seed, mode, log) で同じ結果を作り直せる
 *
 *   mode：'marathon'（レベルを上げて、どこまで続けられるか）・'sprint'（40 列を消すまでのタイム）・'ultra'（2 分間の最高得点）
 *   phase：'countdown'（はじめの 3 秒）→ 'play' → 'over'（出口がふさがれた）か 'done'（40 列を消した・2 分が経った）
 *   操作：{ type: 'move', dir: -1|1 }・{ type: 'rotate', dir: 1|-1 }・{ type: 'soft', down }・{ type: 'hard' }・{ type: 'hold' }
 *   遊び方（options。どのモードにも重ねられる）：penta（5 マスのブロック。盤は 12 列）・invisible（固まって少したつと見えなくなる。終わると全部見える）
 *   対戦（versus.js）：game.afterLock(消した列の数) を、固まって次が出る前に呼ぶ（ふつうは null）。下から列を足すのは raiseRows
 *   できごと（game.emit が設定されていれば呼ぶ。音・光り用）：start・move・rotate・soft・hard・lock・clear・level・hold・over・done
 */

import { createRandom, shuffle } from './random.js';
import { CELLS, GARBAGE, KICKS, PENTAS, PIECES, SIZE, SPAWN_X, cellValue } from './pieces.js';

export const COLS = 10;
export const ROWS = 20;
export const HIDDEN = 2;              // 盤の上の見えない行（出口）
export const TOTAL = ROWS + HIDDEN;
export const PENTA_COLS = 12;          // 5 マスのブロックの盤の幅（置き場がなくなりにくいよう広くする）
export const SHOW_FRAMES = 120;        // 見えないブロック：固まってから、そのまま見える時間（2 秒）
export const FADE_FRAMES = 30;         // そのあと、薄れて消えるまで
export const FPS = 60;

export const COUNTDOWN_FRAMES = 180;   // はじめの 3 秒
export const LOCK_FRAMES = 30;         // 床に着いてから固まるまで（動かすと延びる）
export const MAX_LOCK_RESETS = 15;     // 床の上で動かして、固まるまでを延ばせる回数
export const SOFT_FRAMES = 2;          // ソフトドロップで 1 行落ちるのにかかるフレーム
export const NEXT_COUNT = 5;           // 次のブロックの表示の数
export const LINES_PER_LEVEL = 10;
export const MAX_LEVEL = 20;
export const SPRINT_LINES = 40;
export const ULTRA_FRAMES = 2 * 60 * FPS;

export const MODES = {
    marathon: { label: 'マラソン', note: 'レベルを上げて、どこまで続けられるか' },
    sprint: { label: '40列ラン', note: '40 列を消すまでのタイム' },
    ultra: { label: '2分アタック', note: '2 分間の最高得点' }
};
export const MODE_IDS = Object.keys(MODES);
export const normalizeMode = (id) => (MODE_IDS.includes(id) ? id : 'marathon');

// 列を消した数（0〜4）ごとの点（レベルをかける）と、続けて消したときの上乗せ（1 回ごとに COMBO_BONUS × 続けた回数 × レベル）
export const CLEAR_POINTS = [0, 100, 300, 600, 1000, 1500]; // 5 列は、5 マスのブロックだけ
export const COMBO_BONUS = 50;
export const SOFT_POINT = 1;           // ソフトドロップ 1 行
export const HARD_POINT = 2;           // ハードドロップ 1 行

// 1 行落ちるまでのフレーム数（レベルが上がるほど短い。下限は 1）
export const gravityFrames = (level) => Math.max(1, Math.round(48 * 0.83 ** (level - 1)));
export const levelOf = (lines) => Math.min(MAX_LEVEL, 1 + Math.floor(lines / LINES_PER_LEVEL));

export const emptyBoard = (cols = COLS) => Array.from({ length: TOTAL }, () => new Array(cols).fill(0));

export const colsOf = (options) => (options?.penta ? PENTA_COLS : COLS);
// 遊び方の組み合わせの名前（記録を分ける鍵。ふつうは ''）
export const variantKey = (flags) => (flags?.coop ? `coop-${flags.coop}` : [flags?.penta && 'penta', flags?.invisible && 'invisible'].filter(Boolean).join('-'));
// 遊び方の呼び名（ふつうは ''）
export const variantLabel = (flags) => (flags?.coop ? `協力・${flags.coop === 'cpu' ? 'CPUと' : '2人'}` : [flags?.penta && '5マス', flags?.invisible && '見えないブロック'].filter(Boolean).join('・'));

/**
 * ゲームを作る
 *   options.countdown：はじめの待ち（既定 180 フレーム。テスト・遊び方の図は 0）
 *   options.board：はじめの盤（TOTAL 行の数の配列）。options.queue：先頭に置く種類（そのあとは袋から）
 */
export function createGame(seed, mode = 'marathon', options = {}) {
    const game = {
        seed: seed >>> 0,
        mode: normalizeMode(mode),
        rand: createRandom(seed),
        frame: 0,            // 経ったフレーム（はじめの待ちも数える）
        t: 0,                // 遊んでいるフレーム（タイムは t / 60 秒）
        phase: 'countdown',
        reason: null,        // 終わった理由：'blockout'（出てくる所がふさがれた）・'lockout'（出口の中で固まった）・'goal'・'time'
        countdown: options.countdown ?? COUNTDOWN_FRAMES,
        penta: Boolean(options.penta),
        invisible: Boolean(options.invisible),
        cols: colsOf(options),
        board: options.board ? options.board.map(row => row.slice()) : emptyBoard(colsOf(options)),
        lockedAt: null,      // 見えないブロックのときだけ：マスごとの、固まった時刻（t）
        piece: null,         // { type, rot, x, y }
        hold: null,
        holdUsed: false,
        queue: options.queue ? [...options.queue] : [],
        score: 0,
        lines: 0,
        level: 1,
        combo: -1,           // 続けて消している回数（消さずに固まると -1）
        maxCombo: 0,
        pieces: 0,           // 出てきたブロックの数
        clears: options.penta ? [0, 0, 0, 0, 0, 0] : [0, 0, 0, 0, 0], // 1 列・2 列…を一度に消した回数（[0] は使わない）
        softDown: false,
        gravAcc: 0,
        lockTimer: 0,
        lockResets: 0,
        lowest: 0,
        log: [],
        afterLock: null,
        emit: null
    };
    if (game.invisible) game.lockedAt = emptyBoard(game.cols);
    refillQueue(game);
    if (game.countdown <= 0) begin(game);
    return game;
}

// そのマスの濃さ（1 ならそのまま、0 なら見えない）。見えないブロックでなければ、いつも 1。終わったら全部見せる
export function cellAlpha(game, x, y) {
    if (!game.lockedAt || game.phase === 'over' || game.phase === 'done') return 1;
    const age = game.t - game.lockedAt[y][x];
    return Math.max(0, Math.min(1, 1 - (age - SHOW_FRAMES) / FADE_FRAMES));
}

const emit = (game, event) => { if (typeof game.emit === 'function') game.emit(event); };

// 全部の種類（4 マスは 7 種、5 マスは 18 種）を 1 つの袋に入れてシャッフルし、袋ごとに出す（同じ種類が続きすぎない）
function refillQueue(game) {
    const kinds = game.penta ? PENTAS : PIECES;
    while (game.queue.length < NEXT_COUNT + kinds.length) game.queue.push(...shuffle([...kinds], game.rand));
}

function begin(game) {
    game.phase = 'play';
    emit(game, { type: 'start' });
    spawn(game);
}

// ---------- 盤とブロック ----------

export const cellsOf = (piece) => CELLS[piece.type][piece.rot].map(([x, y]) => [piece.x + x, piece.y + y]);

function fits(game, piece, dx = 0, dy = 0, rot = piece.rot) {
    for (const [x, y] of CELLS[piece.type][rot]) {
        const px = piece.x + dx + x;
        const py = piece.y + dy + y;
        if (px < 0 || px >= game.cols || py < 0 || py >= TOTAL || game.board[py][px]) return false;
    }
    return true;
}

// 出てくる。出口がふさがれていたら、ゲームオーバー
function spawn(game, type = null) {
    if (!type) {
        type = game.queue.shift();
        game.pieces++;     // 袋から出てきたブロックを数える（ホールドから戻したものは数えない）
    }
    refillQueue(game);
    const x = game.penta ? Math.floor((game.cols - SIZE[type]) / 2) : SPAWN_X[type];
    const piece = { type, rot: 0, x, y: 0 };
    game.piece = piece;
    game.gravAcc = 0;
    game.lockTimer = 0;
    game.lockResets = 0;
    game.lowest = 0;
    if (!fits(game, piece)) finish(game, 'over', 'blockout');
}

// 今の位置から真下に落とした位置（影）
export function ghostOf(game, piece = game.piece) {
    if (!piece) return null;
    let dy = 0;
    while (fits(game, piece, 0, dy + 1)) dy++;
    return { ...piece, y: piece.y + dy };
}

const grounded = (game) => !fits(game, game.piece, 0, 1);

// 床の上で動かしたとき、固まるまでの時間を延ばす（回数に限りがある）
function touchLock(game) {
    if (grounded(game) && game.lockResets < MAX_LOCK_RESETS) {
        game.lockTimer = 0;
        game.lockResets++;
    }
}

function finish(game, phase, reason) {
    game.phase = phase;
    game.reason = reason;
    game.softDown = false;
    emit(game, { type: phase, reason, summary: summary(game) });
}

// ---------- 固まる・消える・得点 ----------

function lockPiece(game) {
    const { piece } = game;
    const value = cellValue(piece.type);
    const cells = cellsOf(piece);
    for (const [x, y] of cells) {
        game.board[y][x] = value;
        if (game.lockedAt) game.lockedAt[y][x] = game.t;
    }
    game.piece = null;
    emit(game, { type: 'lock', cells });
    if (cells.every(([, y]) => y < HIDDEN)) return finish(game, 'over', 'lockout'); // 出口の中で固まった

    const full = [];
    for (let y = 0; y < TOTAL; y++) if (game.board[y].every(Boolean)) full.push(y);
    if (full.length) {
        const kept = game.board.filter((_, y) => !full.includes(y));
        game.board = [...full.map(() => new Array(game.cols).fill(0)), ...kept];
        if (game.lockedAt) game.lockedAt = [...full.map(() => new Array(game.cols).fill(0)), ...game.lockedAt.filter((_, y) => !full.includes(y))];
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
    } else {
        game.combo = -1;
    }
    if (game.afterLock) {
        game.afterLock(full.length);
        if (game.phase !== 'play') return;
    }
    game.holdUsed = false;
    spawn(game);
}

// 下から列を足す（対戦のおじゃまの列）。holes は足す列ごとの穴の位置（上から順）。ブロックが盤の上へ押し出されたら終わり
export function raiseRows(game, holes) {
    const n = holes.length;
    if (!n) return;
    const lost = game.board.slice(0, n).some(row => row.some(Boolean));
    game.board = [...game.board.slice(n), ...holes.map(hole => Array.from({ length: game.cols }, (_, x) => (x === hole ? 0 : GARBAGE)))];
    if (game.lockedAt) game.lockedAt = [...game.lockedAt.slice(n), ...holes.map(() => new Array(game.cols).fill(game.t))];
    if (lost) finish(game, 'over', 'garbage');
}

// ---------- 操作 ----------

function execute(game, command) {
    const { piece } = game;
    switch (command.type) {
        case 'soft':
            game.softDown = Boolean(command.down);
            return true;
        case 'move': {
            const dir = command.dir < 0 ? -1 : 1;
            if (!piece || !fits(game, piece, dir, 0)) return false;
            piece.x += dir;
            touchLock(game);
            emit(game, { type: 'move', dir });
            return true;
        }
        case 'rotate': {
            if (!piece) return false;
            const rot = (piece.rot + (command.dir < 0 ? 3 : 1)) % 4;
            for (const [dx, dy] of KICKS) {
                if (!fits(game, piece, dx, dy, rot)) continue;
                piece.rot = rot;
                piece.x += dx;
                piece.y += dy;
                touchLock(game);
                emit(game, { type: 'rotate', dir: command.dir < 0 ? -1 : 1, kicked: dx !== 0 || dy !== 0 });
                return true;
            }
            return false;
        }
        case 'hard': {
            if (!piece) return false;
            const ghost = ghostOf(game);
            const rows = ghost.y - piece.y;
            piece.y = ghost.y;
            game.score += HARD_POINT * rows;
            emit(game, { type: 'hard', rows });
            lockPiece(game);
            return true;
        }
        case 'hold': {
            if (!piece || game.holdUsed) return false;
            const held = game.hold;
            game.hold = piece.type;
            game.holdUsed = true;
            emit(game, { type: 'hold', held: game.hold });
            spawn(game, held);
            return true;
        }
        default:
            return false;
    }
}

/**
 * 操作を 1 つ入れる。遊んでいるとき（phase が 'play'）だけ受け付け、時刻（フレーム）といっしょに記録する
 * 返り値：操作が効いたか（壁際で動けない・もう 1 回ホールドした、などは false。記録には残す）
 */
export function applyCommand(game, command) {
    if (game.phase !== 'play') return false;
    game.log.push({ t: game.frame, ...command });
    return execute(game, command);
}

// ---------- 1 フレーム ----------

export function step(game) {
    if (game.phase === 'countdown') {
        game.frame++;
        game.countdown--;
        if (game.countdown <= 0) begin(game);
        return;
    }
    if (game.phase !== 'play') return;
    game.frame++;
    game.t++;
    if (game.mode === 'ultra' && game.t >= ULTRA_FRAMES) {
        finish(game, 'done', 'time');
        return;
    }
    const { piece } = game;
    if (!piece) return;
    if (grounded(game)) {
        game.lockTimer++;
        if (game.lockTimer >= LOCK_FRAMES) lockPiece(game);
        return;
    }
    game.lockTimer = 0;
    const interval = game.softDown ? Math.min(SOFT_FRAMES, gravityFrames(game.level)) : gravityFrames(game.level);
    game.gravAcc++;
    if (game.gravAcc >= interval) {
        game.gravAcc = 0;
        piece.y++;
        if (piece.y > game.lowest) {
            game.lowest = piece.y;
            game.lockResets = 0;
        }
        if (game.softDown) {
            game.score += SOFT_POINT;
            emit(game, { type: 'soft' });
        }
    }
}

/**
 * 記録から同じ局面を作り直す。log は applyCommand が残したもの
 * options.maxFrames：このフレームまで進める（途中の局面を作り直すとき。省くと、終わるまで）
 */
export function replay(seed, mode, log, options = {}) {
    const game = createGame(seed, mode, options);
    const limit = options.maxFrames ?? 60 * 60 * 60;
    let index = 0;
    for (;;) {
        // その時刻の操作を入れてから、1 フレーム進める（limit の時刻の操作までは入れる）
        while (index < log.length && log[index].t <= game.frame) {
            const { t, ...command } = log[index++];
            applyCommand(game, command);
        }
        if (game.phase === 'over' || game.phase === 'done' || game.frame >= limit) break;
        step(game);
    }
    return game;
}

// 結果（画面の結果・記録に使う）
export function summary(game) {
    return {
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
        cleared: game.phase === 'done' && game.mode === 'sprint',
        ...(game.penta ? { penta: true } : {}),
        ...(game.invisible ? { invisible: true } : {})
    };
}

export { SIZE };
