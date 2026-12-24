/**
 * CPU の判断（DOM に依存しない）
 * 局面と、これまでの局面（千日手の判定に使う）を見て決める。衝立将棋は相手の駒が見えないので、自分の席のビューだけで決める（tsuitate-cpu.js）
 * 乱数はゲームのものを使わず、局面から作る（同じ局面なら同じ手）
 *
 * 強さ（読みは engine.js。深さと局面の数で打ち切り、時間は使わない）
 * - やさしい：ほとんど合法手からの無作為（読まない）。1割強だけ、1手読み（取り合いは読む）に点の大きな迷いを足して指す
 * - ふつう：2手読み。点に少し迷いを足す。ただし見落としがある（ときどき点を使わず、詰まされない手から無作為に指す。
 *   勝ちが読めたときは読みに任せる）
 * - つよい：3手読み
 * 旧い保存の強さ（expert・hard）は normalizeLevel で つよい に読み替える
 * 局面の上限は、スマホで1手数秒以内に収まるように決めた（README に測った値を書く）
 * 持ち時間があるときは、残りの時間から1手に使う時間を決め（clock.js の cpuBudget）、読みをその時間で打ち切る（時間切れにならない）
 */

import { Position } from './rules.js';
import { createRandom } from './random.js';
import { analyze, MATE } from './engine.js';
import { miniAnalyze } from './mini.js';
import { ToriPosition } from './tori.js';
import { moveInfo, createGameView } from './game-view.js';
import { chooseTsuitateMove } from './tsuitate-cpu.js';
import { REPETITION, repetitionWinner } from './game.js';
import { cpuBudget } from './clock.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

const THINK_SHARE = 0.7;   // 1手の時間のうち、読みに使う割合（残りは手を見せる間と、やり取りの分）

export { CPU_LEVELS };
export const LEVELS = {
    // slip：読みの良し悪しを使わず、詰まされない手から無作為に選ぶ割合
    easy: { depth: 1, exact: true, noise: 300, qDepth: 2 },
    normal: { depth: 2, exact: true, noise: 40, qDepth: 4, nodeLimit: 40000, slip: 0.5 },
    strong: { depth: 3, nodeLimit: 60000 }
};
// 3×4 の将棋（盤が小さいので、深く読める）
export const MINI_LEVELS = {
    easy: { depth: 1, noise: 300 },
    normal: { depth: 2, noise: 60, slip: 0.35 },
    strong: { depth: 9, nodeLimit: 60000 }
};
// 5×5 の将棋（手が少ないので、局面の上限まで深く読む）
export const FIVE_LEVELS = { ...LEVELS, strong: { depth: 3, maxDepth: 8, nodeLimit: 60000 } };
// 禽将棋（7×7。本将棋より手が少ないので、局面の上限まで深く読む）
export const TORI_LEVELS = { ...LEVELS, strong: { depth: 3, maxDepth: 6, nodeLimit: 60000 } };
const optionsOf = (game, level) => (game.variant === 'mini' ? MINI_LEVELS : game.variant === 'five' || game.variant === 'kyoto' ? FIVE_LEVELS : game.variant === 'tori' ? TORI_LEVELS : LEVELS)[level];
// やさしいが、無作為ではなく読んで指す割合
const EASY_SENSIBLE = 0.04;
// 旧い強さの id（保存した設定・遊びかけの対局・部屋の保存）を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

// 持ち時間があるとき、手番の側がこの1手に使ってよい時間。時計なしは null
export function clockBudget(game) {
    const seat = game.clockSeat();
    if (seat === null) return null;
    return cpuBudget(game.clockConfig, game.clock[seat], { moves: 40 });
}

// 読みを打ち切る時間（時計なしは null。局面の数だけで打ち切る）
const thinkMs = (game) => {
    const budget = clockBudget(game);
    return budget === null ? null : Math.max(10, Math.floor(budget * THINK_SHARE));
};

const cpuRandom = (pos, ply) => createRandom(((pos.h1 ^ Math.imul(ply + 1, 0x9E3779B1)) >>> 0));

// 千日手で終わる手の点（指す側から見て）。引き分けは 0、連続王手で負けるなら負け
function repetitionScores(game, pos, moves) {
    const fixed = new Map();
    const counts = new Map();
    game.history.forEach(k => counts.set(k, (counts.get(k) ?? 0) + 1));
    const us = pos.side;
    for (const m of moves) {
        pos.make(m);
        const key = pos.toSfen();
        const check = pos.inCheck();
        pos.unmake(m);
        if ((counts.get(key) ?? 0) < REPETITION - 1) continue;
        const winner = repetitionWinner([...game.history, key], [...game.checks, check], key);
        fixed.set(m, winner === null ? 0 : winner === us ? MATE - 1 : -MATE + 1);
    }
    return fixed;
}

// 局面を読んで、手ごとの点を返す
// clock：持ち時間があれば、手番の側の残りの時間で読みを打ち切る（ヒントは時計を見ない）
export function think(game, level = 'normal', { clock = true } = {}) {
    const opt = optionsOf(game, normalizeLevel(level));
    // 3×4 の盤は小さいので、局面の数だけで打ち切る
    if (game.variant === 'mini') return miniAnalyze(game.pos, { ...opt, seen: new Set(game.history) });
    const pos = game.pos.clone();
    const moves = pos.legalMoves();
    const Board = game.variant === 'tori' ? ToriPosition : Position;
    const seen = new Set(game.history.map(sfen => Board.fromSfen(sfen).key));
    const maxMs = clock ? thinkMs(game) : null;
    return analyze(pos, { ...opt, seen, fixed: game.variant === 'tori' ? new Map() : repetitionScores(game, pos, moves), ...(maxMs === null ? {} : { maxMs }) });
}

export function chooseMove(game, level = 'normal', options = {}) {
    level = normalizeLevel(level);
    const opt = optionsOf(game, level);
    const random = cpuRandom(game.pos, game.ply);
    if (level === 'easy' && random() >= EASY_SENSIBLE) {
        // 読まずに、合法手から無作為に選ぶ
        const moves = game.pos.legalMoves();
        return moves.length ? moves[Math.floor(random() * moves.length)] : null;
    }
    const { scored } = think(game, level, options);
    if (!scored.length) return null;
    // 見落とし。勝ちが読めたときは、読みに任せる
    if (opt.slip && !scored.some(s => s.score > MATE - 1000) && random() < opt.slip) {
        const safe = scored.filter(s => s.score > -MATE + 1000);
        if (safe.length) return safe[Math.floor(random() * safe.length)].move;
    }
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ move, score }) => {
        const decided = Math.abs(score) > MATE - 1000;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (value > bestScore) {
            bestScore = value;
            best = move;
        }
    });
    return best;
}

// 手を操作の形にする
export function toCommand(m) {
    const info = moveInfo(m);
    return info.drop ? { type: 'drop', piece: info.drop, to: info.to } : { type: 'move', from: info.from, to: info.to, promote: info.promote };
}

export function decide(game, level = 'normal', options = {}) {
    if (game.fog) {
        if (game.isOver()) return null;
        const m = chooseTsuitateMove(createGameView(game, game.current), normalizeLevel(level));
        if (!m) return null;
        return m.drop ? { type: 'drop', piece: m.drop, to: m.to } : { type: 'move', from: m.from, to: m.to, promote: m.promote };
    }
    const m = chooseMove(game, level, options);
    return m === null ? null : toCommand(m);
}

// 人の番のおすすめの手（ヒント）。CPU（つよい）と同じ読み。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat || game.fog) return null;   // 衝立将棋にヒントはない
    return decide(game, 'strong', { clock: false });
}

// CPU の番なら1手指す。指せたら true
// elapsed：持ち時間があるとき、この手番に CPU がかけた時間（考える前までの分。考えた時間は足して記録する）
// 時間を使い切っていたら、時間切れで終える
export function runCpuStep(game, { elapsed = 0 } = {}) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const started = Date.now();
    const command = decide(game, game.players[seat].cpuLevel ?? 'normal');
    return applyDecision(game, seat, command, elapsed + (Date.now() - started));
}

// 決めた手を指す。断られたら、指せる手の先頭で必ず進める
export function applyDecision(game, seat, command, elapsed = 0) {
    if (game.isFlagged(elapsed)) return game.timeout(seat, elapsed);
    if (command && game.applyCommand(seat, command, elapsed)) return true;
    const fallback = game.legalMoves()[0];
    return fallback !== undefined && game.applyCommand(seat, toCommand(fallback), elapsed);
}
