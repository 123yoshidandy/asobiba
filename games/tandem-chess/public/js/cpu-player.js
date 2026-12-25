/**
 * CPU の手を決める（DOM に依存しない）
 * 自分の面をアルファベータ法で読む。取った駒は相棒に渡るので、読みの中でも自分の持ち駒には入れず、「渡す点」として数える
 * 打ち切りは時間ではなく、読んだ手の数（budget）で決める。判断の揺れは、シードと手数と席から作った乱数を使う
 *
 * - やさしい：8割はでたらめ。ほかは1手先の駒得だけを見る（1手詰めは指す）
 * - ふつう：2手先まで読み、駒の取り合いを確かめる。渡す駒のことは考えず、点のぶれがある
 * - つよい：3手先まで読み、王の周りの危なさ・相棒に渡す駒の値打ち（相棒の面の1手詰めの駒）も数える
 */

import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { PAWN, KNIGHT, DROP_TYPES, moveTo, moveFrom, moveFlag, movePromo, isDrop, typeOf, FLAG_EP, FLAG_CASTLE, moveToUci } from './rules.js';
import { SEATS, standing, canBlockLater } from './game.js';

export const PROFILES = {
    easy: { depth: 1, budget: 2000, random: 0.8, noise: 120, share: 0 },
    normal: { depth: 2, budget: 5000, random: 0, noise: 70, share: 0 },
    strong: { depth: 3, budget: 30000, random: 0, noise: 4, share: 0.4, safety: true }
};
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const normalizeLevel = createNormalizeLevel();

const VALUE = [0, 100, 310, 320, 480, 900, 0];
const POCKET_VALUE = [0, 110, 330, 300, 420, 800, 0];
const MATE = 100000;

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.moveCount, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

function evaluate(pos, ctx) {
    let score = 0;
    const board = pos.board;
    for (let sq = 0; sq < 128; sq++) {
        if (sq & 0x88) { sq += 7; continue; }
        const p = board[sq];
        if (!p) continue;
        const type = p & 7;
        const color = p >> 3;
        const file = sq & 7;
        const rank = color === 0 ? sq >> 4 : 7 - (sq >> 4);
        const center = 3 - Math.max(Math.abs(file - 3.5), Math.abs((sq >> 4) - 3.5));
        let v = VALUE[type];
        if (type === PAWN) v += rank * 6 + (file >= 2 && file <= 5 ? rank * 3 : 0);
        else if (type === KNIGHT || type === 3) v += center * 9 + (rank > 0 ? 14 : 0);
        else if (type === 6) v += rank === 0 ? 30 : -rank * 22;
        score += color === 0 ? v : -v;
    }
    for (const type of DROP_TYPES) score += (pos.pocket[0][type] - pos.pocket[1][type]) * POCKET_VALUE[type];
    if (ctx.safety) {
        for (let color = 0; color < 2; color++) {
            const king = pos.kings[color];
            let open = 0;
            for (const d of [-17, -16, -15, -1, 1, 15, 16, 17]) {
                const sq = king + d;
                if (!(sq & 0x88) && pos.attacked(sq, color ^ 1)) open++;
            }
            // 相手の持ち駒が多いほど、王の周りが空くと危ない
            const hand = DROP_TYPES.reduce((n, type) => n + pos.pocket[color ^ 1][type], 0);
            score -= (color === 0 ? 1 : -1) * open * (12 + Math.min(hand, 4) * 9);
        }
    }
    return pos.turn === 0 ? score : -score;
}

const near = (a, b) => Math.abs((a & 7) - (b & 7)) <= 2 && Math.abs((a >> 4) - (b >> 4)) <= 2;

// 読む順：取る手（大きい駒を小さい駒で）・成り・王のそばに打つ手・ほか
function ordered(pos, moves, quiet) {
    const enemy = pos.kings[pos.turn ^ 1];
    const scored = [];
    for (const m of moves) {
        let score = 0;
        if (isDrop(m)) {
            const close = near(moveTo(m), enemy);
            if (quiet && !close && !near(moveTo(m), pos.kings[pos.turn])) continue;
            score = close ? 60 + ((m >> 14) & 7) : 0;
        } else {
            const target = moveFlag(m) === FLAG_CASTLE ? 0 : pos.board[moveTo(m)];
            if (target) score = 1000 + VALUE[typeOf(target)] - VALUE[typeOf(pos.board[moveFrom(m)])] / 10;
            else if (moveFlag(m) === FLAG_EP) score = 1090;
            if (movePromo(m)) score += 800;
            if (moveFlag(m) === FLAG_CASTLE) score += 70;
        }
        scored.push([score, m]);
    }
    return scored.sort((a, b) => b[0] - a[0]).map(x => x[1]);
}

// 指して読み、戻す。取った駒は持ち駒に残さず、相棒に渡す点（gain）にする
function visit(pos, m, ctx, fn) {
    const us = pos.turn;
    let type = 0;
    if (!isDrop(m) && moveFlag(m) !== FLAG_CASTLE) {
        const sq = moveFlag(m) === FLAG_EP ? moveTo(m) + (us === 0 ? -16 : 16) : moveTo(m);
        if (pos.board[sq]) type = pos.promoted[sq] ? PAWN : typeOf(pos.board[sq]);
    }
    if (!pos.make(m)) return null;
    ctx.nodes++;
    if (type) pos.pocket[us][type]--;
    const result = fn(type ? ctx.gain[us][type] : 0);
    if (type) pos.pocket[us][type]++;
    pos.unmake();
    return result;
}

// 取り合いだけを読む
function quiesce(pos, alpha, beta, ctx, ply) {
    const stand = evaluate(pos, ctx);
    if (stand >= beta || ply >= 6 || ctx.nodes >= ctx.budget) return stand;
    alpha = Math.max(alpha, stand);
    let best = stand;
    for (const m of ordered(pos, pos.generate([], true), false)) {
        const score = visit(pos, m, ctx, (gain) => gain - quiesce(pos, gain - beta, gain - alpha, ctx, ply + 1));
        if (score === null) continue;
        best = Math.max(best, score);
        alpha = Math.max(alpha, score);
        if (alpha >= beta) break;
    }
    return best;
}

function search(pos, depth, alpha, beta, ctx, ply) {
    const check = pos.inCheck();
    if (depth <= 0 && !(check && ply < 4)) return quiesce(pos, alpha, beta, ctx, 0);
    let best = -Infinity;
    let any = false;
    for (const m of ordered(pos, pos.generate([]), !check)) {
        const score = visit(pos, m, ctx, (gain) => gain - search(pos, depth - 1, gain - beta, gain - alpha, ctx, ply + 1));
        if (score === null) continue;
        any = true;
        best = Math.max(best, score);
        alpha = Math.max(alpha, score);
        if (alpha >= beta || ctx.nodes >= ctx.budget) break;
    }
    if (any) return best;
    if (!check) return evaluate(pos, ctx) - 50;
    // 駒が届けば守れる王手は、詰みではない（待つことになる）
    return canBlockLater(pos) ? -700 : -MATE + ply;
}

// 相棒に駒を渡すと点になる。相棒が次に打てば詰む駒は、とくに大きく
function gains(game, seat, profile) {
    const { board } = SEATS[seat];
    const other = game.boards[1 - board];
    return [0, 1].map(color => {
        const table = [0, 0, 0, 0, 0, 0, 0];
        if (!profile.share) return table;
        const partner = color ^ 1;
        for (const type of DROP_TYPES) {
            table[type] = POCKET_VALUE[type] * profile.share;
            if (other.turn === partner && matesByDrop(other, type)) table[type] += 3000;
        }
        return table;
    });
}

// pos の手番の側が、type を1枚もらえば打って詰ませられるか
export function matesByDrop(pos, type) {
    const counts = pos.pocket[pos.turn];
    const saved = counts.slice();
    counts.fill(0);
    counts[type] = 1;
    const drops = [];
    pos.generateDrops(drops);
    const enemy = pos.kings[pos.turn ^ 1];
    const found = drops.some(m => {
        if (!near(moveTo(m), enemy) || !pos.make(m)) return false;
        const mate = pos.inCheck() && standing(pos) === 'mate';
        pos.unmake();
        return mate;
    });
    counts.set(saved);
    return found;
}

// 打てる手ごとの点（高いほどよい）を読んで、いちばんよい手を返す
export function bestMove(game, seat, profile = PROFILES.normal, random = cpuRandom(game, seat)) {
    const pos = game.boardOf(seat);
    const legal = pos.legalMoves();
    if (legal.length === 0) return null;
    // 1手詰めは、どの強さでも指す
    for (const m of legal) {
        pos.make(m);
        const mate = pos.inCheck() && standing(pos) === 'mate';
        pos.unmake();
        if (mate) return m;
    }
    if (profile.random && random() < profile.random) return legal[Math.floor(random() * legal.length)];
    const ctx = { nodes: 0, budget: profile.budget, safety: !!profile.safety, gain: gains(game, seat, profile) };
    const noise = legal.map(() => (random() - 0.5) * 2 * profile.noise);
    let order = ordered(pos, legal, false).map(m => ({ m, noise: noise[legal.indexOf(m)] }));
    let best = order[0].m;
    // 深さを1つずつ増やし、読み切れた深さの結果を使う
    for (let depth = 1; depth <= profile.depth; depth++) {
        let top = -Infinity;
        let found = null;
        let complete = true;
        for (const item of order) {
            const score = visit(pos, item.m, ctx, (gain) => {
                const floor = top === -Infinity ? -Infinity : top - item.noise;
                return gain - search(pos, depth - 1, -Infinity, gain - floor, ctx, 1);
            });
            item.score = score + item.noise;
            if (item.score > top) {
                top = item.score;
                found = item.m;
            }
            if (ctx.nodes >= ctx.budget) {
                complete = false;
                break;
            }
        }
        if (complete || depth === 1) best = found ?? best;
        if (!complete) break;
        order = order.sort((a, b) => b.score - a.score);
    }
    return best;
}

const toCommand = (move) => {
    const uci = moveToUci(move);
    const drop = uci[1] === '@';
    const promo = !drop && uci.length === 5 ? uci[4] : '';
    return { type: 'move', from: uci.slice(0, 2), to: uci.slice(2, 4), ...(promo ? { promo } : {}) };
};

export function chooseCpuCommand(game, seat, profile) {
    const move = bestMove(game, seat, profile ?? PROFILES[normalizeLevel(game.players[seat].cpuLevel)]);
    return move === null ? null : toCommand(move);
}

// ヒント：seat のおすすめの手。CPU の強さの設定には関係しない
export function suggest(game, seat) {
    if (game.isOver() || game.turn !== seat) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

// seat の CPU に1手打たせる。決めた手が断られたら、合法手の先頭を指す
export function runCpuStep(game, seat, profile) {
    if (game.isOver() || game.turn !== seat) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    const first = game.boardOf(seat).legalMoves()[0];
    return first !== undefined && game.applyCommand(seat, toCommand(first));
}
