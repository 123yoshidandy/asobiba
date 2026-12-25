/**
 * CPU との対戦（DOM に触れない）。同じシード（ブロックの出る順が同じ）の盤を 2 つ同時に進め、消した列を相手の盤の下から送る
 *
 * 送る列：1 列消し 0・2 列 1・3 列 2・4 列 4（5 マスの 5 列は 5）。続けて消すと、続けた回数の半分（切り捨て・3 列まで）を足す
 * 相殺：送る列は、まず自分に来ている列を打ち消し、残りを相手へ送る
 * せり上がり：列を消さずに固まったとき、来ている列が下からせり上がる（1 回に RISE_MAX 列まで。残りは次に回る）
 * 穴：1 回に送った列は穴が同じ縦の位置。位置は、受ける側ごとのシードの乱数で決める
 * 長引いたら（SUDDEN_START から）、SUDDEN_EVERY ごとに両方へ列が来る。1 分ごとに 1 列ずつ増えるので、対戦は必ず終わる
 * 盤が上へあふれるか、出口がふさがれたら負け。同じフレームに両方なら引き分け
 *
 * 0 番は人（match.players[0].log に操作が残る）、1 番は CPU。CPU も人と同じ操作（applyCommand）で動かし、乱数はシードから作るので、
 * シード・強さ・人の操作の記録が同じなら、同じ対戦になる（replayVersus）
 */

import { FPS, applyCommand, createGame, raiseRows, step } from './game.js';
import { createRandom } from './random.js';
import { CELLS, SIZE } from './pieces.js';
import { evaluate, fitsAt } from './race-adapter.js';

export const VERSUS_LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const ATTACK = [0, 0, 1, 2, 4, 5];
export const RISE_MAX = 8;
export const SUDDEN_START = 3 * 60 * FPS;
export const SUDDEN_EVERY = 10 * FPS;

/**
 * CPU の強さ（時間はフレーム）。drop：1 個を置くまで、op：回す・動かすの間隔、noise：評価のぶれ、
 * blunder：でたらめな所に置く割合、hold：ホールドも比べる
 */
const BOT = {
    easy: { drop: 170, op: 12, noise: 4, blunder: 0.3, hold: false },
    normal: { drop: 85, op: 6, noise: 0.9, blunder: 0, hold: false },
    strong: { drop: 48, op: 3, noise: 0, blunder: 0, hold: true }
};

export const attackOf = (lines, combo) => (lines ? ATTACK[lines] + Math.min(3, Math.floor(Math.max(0, combo) / 2)) : 0);
export const pendingRows = (match, p) => match.pending[p].reduce((sum, batch) => sum + batch.rows, 0);

const emit = (match, event) => { if (typeof match.emit === 'function') match.emit(event); };

// p に rows 列を送る（穴の位置は、受ける側の乱数）
export function sendRows(match, p, rows) {
    if (rows <= 0) return;
    const hole = Math.floor(match.holeRandom[p]() * match.players[p].cols);
    match.pending[p].push({ rows, hole });
    emit(match, { type: 'incoming', to: p, rows });
}

// p のブロックが固まった（lines 列消した）
function afterLock(match, p, lines) {
    const game = match.players[p];
    const queue = match.pending[p];
    if (lines) {
        let attack = attackOf(lines, game.combo);
        while (attack > 0 && queue.length) {
            const cut = Math.min(attack, queue[0].rows);
            attack -= cut;
            queue[0].rows -= cut;
            if (!queue[0].rows) queue.shift();
        }
        match.sent[p] += attack;
        sendRows(match, 1 - p, attack);
        return;
    }
    const holes = [];
    while (queue.length && holes.length < RISE_MAX) {
        holes.push(queue[0].hole);
        if (!--queue[0].rows) queue.shift();
    }
    if (holes.length) {
        emit(match, { type: 'rise', to: p, rows: holes.length });
        raiseRows(game, holes);
    }
}

/**
 * 対戦を作る。options：level（CPU の強さ）・penta・invisible・countdown
 *   bots：[0 番の強さ, 1 番の強さ]（確かめ用。0 番も CPU にする）
 */
export function createVersus(seed, options = {}) {
    const level = VERSUS_LEVELS[options.level] ? options.level : 'normal';
    const bots = options.bots ?? [null, level];
    const players = [0, 1].map(() => createGame(seed, 'marathon', {
        countdown: options.countdown, penta: options.penta, invisible: options.invisible
    }));
    const match = {
        level,
        seed: seed >>> 0,
        players,
        pending: [[], []],       // 来る列：[{ rows, hole }]
        sent: [0, 0],            // 相手へ送った列（打ち消しに使った分は数えない）
        holeRandom: [createRandom((seed ^ 0x51ab3c7d) >>> 0), createRandom((seed ^ 0x2e8f90a1) >>> 0)],
        bots: bots.map((id, p) => (id ? { level: id, random: createRandom((seed ^ (0x6c078965 + p)) >>> 0), piece: null, plan: null, age: 0 } : null)),
        over: false,
        winner: null,            // 0・1・null（引き分け）
        emit: null
    };
    players.forEach((game, p) => { game.afterLock = (lines) => afterLock(match, p, lines); });
    return match;
}

// どちらかの盤があふれたら、勝ち負けを決めて止める
function judge(match) {
    if (match.over) return;
    const dead = match.players.map(game => game.phase === 'over');
    if (!dead[0] && !dead[1]) return;
    match.over = true;
    match.winner = dead[0] && dead[1] ? null : dead[0] ? 1 : 0;
    if (match.winner !== null) {
        const game = match.players[match.winner];
        game.phase = 'done';
        game.reason = 'win';
        game.softDown = false;
    }
}

// 人の操作を 1 つ入れる
export function applyVersus(match, command) {
    if (match.over) return false;
    const ok = applyCommand(match.players[0], command);
    judge(match);
    return ok;
}

// ---------- CPU ----------

// その種類を置ける場所の中で、いちばんよいもの
function best(board, type, y, penta, noise, random) {
    let found = null;
    for (let rot = 0; rot < 4; rot++) {
        for (let x = 1 - SIZE[type]; x < board[0].length; x++) {
            if (!fitsAt(board, type, rot, x, y)) continue;
            let drop = y;
            while (fitsAt(board, type, rot, x, drop + 1)) drop++;
            const value = evaluate(board, type, rot, x, drop, penta) + (noise ? (random() - 0.5) * 2 * noise : 0);
            if (!found || value > found.value) found = { rot, x, drop, value };
        }
    }
    return found;
}

// 置くと消える列の数
function linesAt(board, type, rot, x, y) {
    const rows = new Map();
    for (const [cx, cy] of CELLS[type][rot]) rows.set(y + cy, [...(rows.get(y + cy) ?? []), x + cx]);
    return [...rows].filter(([row, filled]) => board[row].every((value, i) => value || filled.includes(i))).length;
}

function plan(game, bot) {
    const setting = BOT[bot.level] ?? BOT.normal;
    const { type, y } = game.piece;
    if (setting.blunder && bot.random() < setting.blunder) {
        return { rot: Math.floor(bot.random() * 4), x: Math.floor(bot.random() * (game.cols - 1)), hold: false };
    }
    const noise = setting.noise + (game.invisible ? 0.6 : 0);
    const now = best(game.board, type, y, game.penta, noise, bot.random);
    if (setting.hold && !game.holdUsed) {
        const other = game.hold ?? game.queue[0];
        const swapped = best(game.board, other, 0, game.penta, noise, bot.random);
        // まとめて消して送れる置き方を少し好む
        const rate = (kind, choice) => (choice ? choice.value + 0.6 * ATTACK[linesAt(game.board, kind, choice.rot, choice.x, choice.drop)] : -Infinity);
        if (rate(other, swapped) > rate(type, now) + 0.001) return { hold: true };
    }
    return now ? { rot: now.rot, x: now.x, hold: false } : { rot: 0, x: game.piece.x, hold: false };
}

// CPU の 1 フレーム。ブロックが出たら置き場所を決め、間をあけて回し・動かし、時間が来たら落とす
function botTick(match, p) {
    const bot = match.bots[p];
    const game = match.players[p];
    if (game.phase !== 'play' || !game.piece) return;
    const setting = BOT[bot.level] ?? BOT.normal;
    if (bot.piece !== game.piece) {
        bot.piece = game.piece;
        bot.plan = plan(game, bot);
        bot.age = 0;
    }
    bot.age++;
    if (bot.age % setting.op) return;
    const { piece } = game;
    if (bot.plan.hold) {
        applyCommand(game, { type: 'hold' });
    } else if (piece.rot !== bot.plan.rot) {
        if (!applyCommand(game, { type: 'rotate', dir: 1 })) bot.plan.rot = piece.rot;
    } else if (piece.x !== bot.plan.x) {
        if (!applyCommand(game, { type: 'move', dir: bot.plan.x < piece.x ? -1 : 1 })) bot.plan.x = piece.x;
    } else if (bot.age >= setting.drop) {
        applyCommand(game, { type: 'hard' });
    }
}

// ---------- 1 フレーム ----------

export function stepVersus(match) {
    judge(match);
    if (match.over) return;
    match.bots.forEach((bot, p) => { if (bot) botTick(match, p); });
    for (const game of match.players) step(game);
    const [game] = match.players;
    const late = game.t - SUDDEN_START;
    if (game.phase === 'play' && late >= 0 && late % SUDDEN_EVERY === 0) {
        const rows = 1 + Math.floor(late / (60 * FPS));
        for (let p = 0; p < 2; p++) sendRows(match, p, rows);
        emit(match, { type: 'sudden', rows });   // 知らせは、列が来る知らせより後（画面の一言を残す）
    }
    judge(match);
}

// 人の操作の記録から、同じ対戦を作り直す。options は createVersus と同じ。maxFrames で止められる
export function replayVersus(seed, log, options = {}) {
    const match = createVersus(seed, options);
    const [game] = match.players;
    const limit = options.maxFrames ?? 60 * 60 * 30;
    let index = 0;
    for (;;) {
        while (index < log.length && log[index].t <= game.frame) {
            const { t, ...command } = log[index++];
            applyVersus(match, command);
        }
        if (match.over || game.frame >= limit) break;
        stepVersus(match);
    }
    return match;
}
