/**
 * CPU の手を決める（DOM に依存しない）
 * - ゲームの乱数は使わない。揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 賽は振るだけ（roll）。選ぶのは、どの駒を動かすかだけ。先の賽の目は知らないので、0〜4 の確率で考える
 * - やさしい：90% は動かせる駒からでたらめに選び、残りの10% だけふつうと同じ選び方をする
 * - ふつう：動かした直後の盤だけを見て選ぶ（先は読まない）。15% は適当に選ぶ
 * - （やさしいの残り10%は、上がる ＞ 取る ＞ 花のマス ＞ 先の駒を進める、の順）
 * - つよい：動かしたあとの盤から、相手の番、次の自分の番…と、賽の5通りを確率で重みづけして決まった手数だけ先を読む
 * - ヒントは強さによらず、つよいと同じ読み（揺れなし）で選ぶ
 */

import { legalMoves, applyMove, hasWon, isRosette, isShared, START, DONE, SAFE } from './rules.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { randomRate: 0.9, strategy: 'simple' },
    normal: { randomRate: 0.15, strategy: 'search', depth: 0 },
    strong: { randomRate: 0, strategy: 'search', depth: 2 },
    random: { randomRate: 1, strategy: 'simple' } // でたらめ（強さを測る比較用）
};

export const normalizeLevel = createNormalizeLevel();

// 0〜4 の出る割合（四面体の賽4つ）
export const ROLL_ODDS = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16];

export function cpuSeat(game) {
    if (game.isOver()) return null;
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export const isCpuTurn = (game) => cpuSeat(game) !== null;

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const pick = (list, random) => list[Math.floor(random() * list.length)];

function simpleScore(move) {
    if (move.to === DONE) return 1000;
    return (move.capture ? 500 : 0) + (isRosette(move.to) ? 200 : 0) + move.from;
}

// 駒1つの価値：進んだ分に、上がり・取られない場所の分を足す
function pieceValue(pos) {
    if (pos === DONE) return 19;
    if (pos === START) return 0;
    let value = pos;
    if (pos === SAFE) value += 3.5;
    else if (!isShared(pos)) value += 1;     // 自分の列は取られない
    if (pos > 12) value += 1.5;
    return value;
}

// 中の列にいる駒が、次の相手の1回で取られる見込み（割合×失う価値）
function risk(state, seat) {
    let total = 0;
    for (const pos of state.pieces[seat]) {
        if (!isShared(pos) || pos === SAFE) continue;
        let odds = 0;
        for (let roll = 1; roll <= 4; roll++) {
            const from = pos - roll;
            if (from >= 0 && state.pieces[1 - seat].includes(from)) odds += ROLL_ODDS[roll];
        }
        total += Math.min(1, odds) * pieceValue(pos);
    }
    return total;
}

// seat から見た盤の点。next は次に振る側
function evaluate(state, seat, next) {
    const side = (s) => state.pieces[s].reduce((sum, p) => sum + pieceValue(p), 0) - risk(state, s) * (next === s ? 0.15 : 0.7);
    return side(seat) - side(1 - seat);
}

const copy = (state) => ({ pieces: [state.pieces[0].slice(), state.pieces[1].slice()] });

function after(state, turn, move) {
    const next = copy(state);
    applyMove(next, turn, move.piece, move.to);
    return { state: next, turn: isRosette(move.to) ? turn : 1 - turn, won: hasWon(next, turn) };
}

// turn がこれから振る局面の、seat から見た期待値。depth は読む手番の数（花のもう一度も1つに数える）
function expected(state, turn, seat, depth) {
    if (depth <= 0) return evaluate(state, seat, turn);
    let total = 0;
    for (let roll = 0; roll <= 4; roll++) {
        const moves = legalMoves(state, turn, roll);
        let value = null;
        if (moves.length === 0) value = expected(state, 1 - turn, seat, depth - 1);
        for (const move of moves) {
            const v = valueOf(state, turn, move, seat, depth - 1);
            if (value === null || (turn === seat ? v > value : v < value)) value = v;
        }
        total += ROLL_ODDS[roll] * value;
    }
    return total;
}

function valueOf(state, turn, move, seat, depth) {
    const r = after(state, turn, move);
    if (r.won) return turn === seat ? 1000 : -1000;
    return expected(r.state, r.turn, seat, depth);
}

export function chooseMove(game, seat, profile, random = null) {
    const state = game.state;
    const moves = legalMoves(state, seat, state.roll);
    if (!moves.length) return null;
    if (moves.length === 1) return moves[0].piece;
    if (random && random() < profile.randomRate) return pick(moves, random).piece;
    const score = profile.strategy === 'search' ? (m => valueOf(state, seat, m, seat, profile.depth)) : simpleScore;
    let best = null;
    let bestScore = -Infinity;
    for (const m of moves) {
        const v = score(m);
        if (v > bestScore) { bestScore = v; best = m; }
    }
    return best.piece;
}

// 今の手番の席 seat の操作を決める（ゲームの状態は変えない）
export function chooseCpuCommand(game, seat, profile) {
    if (game.isOver() || game.state.current !== seat) return null;
    if (game.state.phase === 'roll') return { type: 'roll' };
    const piece = chooseMove(game, seat, profile, cpuRandom(game, seat));
    return piece === null ? null : { type: 'move', piece };
}

export function suggest(game, seat) {
    if (game.isOver() || game.state.current !== seat) return null;
    if (game.state.phase === 'roll') return { type: 'roll' };
    const piece = chooseMove(game, seat, PROFILES.strong, null);
    return piece === null ? null : { type: 'move', piece };
}

// CPU の席が1手打つ。打てたら true
export function runCpuStep(game, profile, seat = cpuSeat(game)) {
    if (seat === null) return false;
    const command = chooseCpuCommand(game, seat, profile ?? PROFILES.normal);
    return command ? game.applyCommand(seat, command) : false;
}
