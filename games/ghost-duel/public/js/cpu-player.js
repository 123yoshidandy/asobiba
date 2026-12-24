/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビューだけを見て決める（相手の駒の正体は見えない）。乱数はゲームのものを使わず、シード・手数・席から作る
 *
 * 強さ（時間は使わない）
 * - やさしい：ほとんど無作為。外へ出せるときは出す
 * - ふつう：1手先を、相手の正体をどれも同じ確からしさと見て比べる。迷いが大きい
 * - つよい：相手の動き方から、駒ごとの「良いおばけらしさ」を推し量り（inferGood）、取る得と損、
 *   取られる危険、出口までの近さと相手の出口の守りを比べる
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { NEIGHBORS, CELLS, GOODS, GOOD, EXITS, EACH, distance, exitDistance, rowOf, zoneOf } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

const cpuRandom = (salt, view) => createRandom((Math.imul((salt ?? 0) ^ 0x5bd1e995, 0x9E3779B1) ^ Math.imul(view.ply * 2 + (view.you ?? 0) + 1, 0x85EBCA6B)) >>> 0);

export const isCpuTurn = (game) => !game.isOver() && cpuActor(game) !== null;

// 次に打つ CPU の席（並べる段階は、まだ決めていない CPU の席）
export function cpuActor(game) {
    const seat = game.actors().find(s => game.players[s].isCPU);
    return seat ?? null;
}

// ---- 推し量り ----

/**
 * 盤の上の相手の駒ごとの、良いおばけである確からしさ（id → 0〜1）
 * 手の記録をたどって、動き方を数える：前へ進む・出口へ寄る・こちらの駒の隣へ踏み込む・狙われて逃げる・狙われても動かない
 * 残りの良いおばけの数に合うように、全体を寄せる
 */
export function inferGood(view) {
    const me = view.you;
    const foe = 1 - me;
    const sq = view.pieces.map(p => zoneOf(p.seat)[p.id % EACH]);
    const board = Array(CELLS).fill(-1);
    sq.forEach((c, id) => { board[c] = id; });
    const score = view.pieces.map(() => 0);
    const threatenedBy = (cell, seat) => NEIGHBORS[cell].some(n => board[n] >= 0 && view.pieces[board[n]].seat === seat);
    for (const m of view.history) {
        if (m.seat === foe) {
            const threatened = threatenedBy(m.from, me);
            // 狙われた駒のうち、動かさずに置いた駒は、取られてもよい（悪い）寄り
            view.pieces.forEach(p => {
                if (p.seat === foe && p.id !== m.id && sq[p.id] >= 0 && threatenedBy(sq[p.id], me)) score[p.id] -= 0.25;
            });
            if (m.to >= 0) {
                const into = NEIGHBORS[m.to].some(n => n !== m.from && board[n] >= 0 && view.pieces[board[n]].seat === me);
                if (threatened && !into && m.captured === null) score[m.id] += 1.2;          // 逃げた
                else if (into && m.captured === null) score[m.id] -= 0.6;                    // 自分から隣へ来た（誘い）
                if (exitDistance(m.to, foe) < exitDistance(m.from, foe)) score[m.id] += 0.35; // 出口へ寄った
                const forward = foe === 1 ? rowOf(m.to) - rowOf(m.from) : rowOf(m.from) - rowOf(m.to);
                if (forward > 0 && exitDistance(m.to, foe) <= 3) score[m.id] += 0.35;
            }
        }
        board[m.from] = -1;
        if (m.captured !== null) sq[m.captured] = -1;
        if (m.to >= 0) board[m.to] = m.id;
        sq[m.id] = m.to;
    }
    const hidden = view.pieces.filter(p => p.seat === foe && p.alive);
    const goods = GOODS - view.lost[foe].good;
    return fit(hidden.map(p => [p.id, score[p.id]]), goods);
}

// 合計が goods になるように、ロジスティックのずれを二分して合わせる
function fit(scores, goods) {
    const prob = new Map();
    let low = -30;
    let high = 30;
    for (let i = 0; i < 40; i++) {
        const mid = (low + high) / 2;
        const sum = scores.reduce((s, [, v]) => s + 1 / (1 + Math.exp(-(v + mid))), 0);
        if (sum > goods) high = mid;
        else low = mid;
    }
    scores.forEach(([id, v]) => prob.set(id, 1 / (1 + Math.exp(-(v + low)))));
    return prob;
}

// ---- 手の評価 ----

// 空いたマスをたどった、出口までの歩数（通れなければ大きい値）
function pathLength(board, pieces, from, seat) {
    const exits = EXITS[seat];
    if (exits.includes(from)) return 0;
    const seen = new Set([from]);
    let frontier = [from];
    for (let step = 1; frontier.length; step++) {
        const next = [];
        for (const c of frontier) {
            for (const n of NEIGHBORS[c]) {
                if (seen.has(n) || (board[n] >= 0 && pieces[board[n]].seat === seat)) continue;
                if (exits.includes(n)) return step;
                seen.add(n);
                if (board[n] < 0) next.push(n);
            }
        }
        frontier = next;
    }
    return 12;
}

/**
 * 指したあとの盤の値（自分から見て）。probs：相手の駒の良いおばけらしさ
 */
function evaluate(view, board, pieces, probs, weights) {
    const me = view.you;
    const foe = 1 - me;
    const myLost = view.lost[me];
    const foeLost = view.lost[foe];
    const mine = pieces.filter(p => p.seat === me && p.sq >= 0);
    const theirs = pieces.filter(p => p.seat === foe && p.sq >= 0);
    // 取られる値段：良いおばけは残りが少ないほど重く、悪いおばけは取られるほど得（4個目で勝ち）
    const goodLoss = [30, 45, 80, 1000][myLost.good] ?? 1000;
    const badGain = [2, 8, 25, 1000][myLost.bad] ?? 1000;
    let value = 0;
    let worst = 0;
    let bait = 0;
    for (const p of mine) {
        const attackers = NEIGHBORS[p.sq].filter(n => board[n] >= 0 && pieces[board[n]].seat === foe).length;
        if (attackers) {
            if (p.type === GOOD) worst = Math.max(worst, goodLoss * weights.risk);
            else bait = Math.max(bait, badGain * weights.bait);
        }
        if (p.type === GOOD) {
            const path = pathLength(board, pieces, p.sq, me);
            value += weights.advance * (12 - Math.min(12, path));
            // 相手の駒が近くにいないまま出口にいれば、次の番で勝ち
            if (path === 0 && !attackers) value += 500 * weights.exit;
            else if (path <= 2) value += weights.exit * (3 - path) * 6 / (1 + attackers * 3);
        } else {
            // 悪いおばけは、相手の駒の近くへ出て、取らせる・通り道をふさぐ
            const near = Math.min(...theirs.map(t => distance(p.sq, t.sq)));
            value -= weights.lure * near;
        }
    }
    value -= worst;
    value += bait;
    // 相手の出口（こちらの角）への近さ。近い駒ほど、良いおばけらしいほど危ない
    let danger = 0;
    for (const t of theirs) {
        const p = probs.get(t.id) ?? 0.5;
        const d = exitDistance(t.sq, foe);
        const guards = NEIGHBORS[t.sq].filter(n => board[n] >= 0 && pieces[board[n]].seat === me).length;
        if (d === 0) danger = Math.max(danger, p * (guards ? 80 : 600) * weights.guard);
        else if (d <= 2) danger += p * weights.guard * (3 - d) * 10 / (1 + guards);
        // 良いおばけらしい駒には、近づく
        const near = Math.min(...mine.map(m => distance(m.sq, t.sq)));
        value -= weights.chase * p * near;
    }
    return value - danger;
}

// この手で相手の駒を取る得（自分から見て）。良い確率 p
function captureValue(view, p, weights) {
    const foe = 1 - view.you;
    const lost = view.lost[foe];
    const gain = [25, 35, 70, 1000][lost.good] ?? 1000;
    const loss = [6, 18, 60, 1000][lost.bad] ?? 1000;
    return weights.capture * (p * gain - (1 - p) * loss);
}

const WEIGHTS = {
    normal: { risk: 0.4, bait: 0.1, advance: 1.2, exit: 1, lure: 0.2, guard: 0.5, chase: 0.3, capture: 0.8, noise: 14 },
    strong: { risk: 0.75, bait: 0.6, advance: 2, exit: 1, lure: 0.5, guard: 1, chase: 0.8, capture: 1, noise: 1.5 }
};

function scoreMoves(view, level) {
    const me = view.you;
    const weights = WEIGHTS[level];
    let probs;
    if (level === 'strong') probs = inferGood(view);
    else {
        const hidden = view.pieces.filter(p => p.seat !== me && p.alive);
        probs = new Map(hidden.map(p => [p.id, (GOODS - view.lost[1 - me].good) / hidden.length]));
    }
    return view.moves.map(move => {
        if (move.to < 0) return { move, value: 1e6 };
        const pieces = view.pieces.map(p => ({ ...p }));
        const board = [...view.board];
        const id = board[move.from];
        const target = board[move.to];
        let value = 0;
        if (target >= 0) {
            value += captureValue(view, probs.get(target) ?? 0.5, weights);
            pieces[target].sq = -1;
        }
        board[move.from] = -1;
        board[move.to] = id;
        pieces[id].sq = move.to;
        value += evaluate(view, board, pieces, probs, weights);
        // 直前に自分が指した手を戻すのは避ける（行ったり来たりを防ぐ）
        const last = view.history.findLast(m => m.seat === me);
        if (last && last.id === id && last.from === move.to) value -= 6;
        return { move, value };
    });
}

// ---- つよいの先読み ----
// 推し量った確からしさに合わせて、相手の正体を何通りか仮に決め（world）、それぞれを数手先まで読んで、値を足し合わせる

const WIN = 100000;
const RACE = [70, 40, 24, 15, 10, 6, 4, 2, 1, 0, 0];
const TAKEN_GOOD = [0, 14, 32, 58];
const TAKEN_BAD = [0, 3, 10, 26];
export const SEARCH = { worlds: 12, depth: 3, shape: 1 };

// 手番の側から見た値
function worldValue(world, seat) {
    const { sq, good, owner, lostGood, lostBad } = world;
    const foe = 1 - seat;
    let value = TAKEN_GOOD[lostGood[foe]] - TAKEN_GOOD[lostGood[seat]] + TAKEN_BAD[lostBad[seat]] - TAKEN_BAD[lostBad[foe]];
    const best = [0, 0];
    const sum = [0, 0];
    for (let id = 0; id < sq.length; id++) {
        if (sq[id] < 0 || !good[id]) continue;
        const race = RACE[exitDistance(sq[id], owner[id])];
        best[owner[id]] = Math.max(best[owner[id]], race);
        sum[owner[id]] += race;
    }
    return value + (best[seat] - best[foe]) + (sum[seat] - sum[foe]) * 0.15;
}

function search(world, seat, depth, alpha, beta) {
    const { board, sq, good, owner } = world;
    // 出口の良いおばけがいれば、この番で勝ち
    for (const e of EXITS[seat]) if (board[e] >= 0 && owner[board[e]] === seat && good[board[e]]) return WIN + depth;
    if (depth === 0) return worldValue(world, seat);
    const moves = [];
    for (let id = 0; id < sq.length; id++) {
        const from = sq[id];
        if (from < 0 || owner[id] !== seat) continue;
        for (const to of NEIGHBORS[from]) {
            const t = board[to];
            if (t >= 0 && owner[t] === seat) continue;
            if (t >= 0) moves.unshift([id, from, to]);
            else moves.push([id, from, to]);
        }
    }
    for (const [id, from, to] of moves) {
        const value = tryMove(world, seat, id, from, to, depth, alpha, beta);
        if (value > alpha) alpha = value;
        if (alpha >= beta) break;
    }
    return alpha;
}

function tryMove(world, seat, id, from, to, depth, alpha, beta) {
    const { board, sq, good, lostGood, lostBad } = world;
    const foe = 1 - seat;
    const t = board[to];
    board[from] = -1;
    board[to] = id;
    sq[id] = to;
    let value;
    if (t >= 0) {
        sq[t] = -1;
        const counts = good[t] ? lostGood : lostBad;
        counts[foe]++;
        if (lostGood[foe] >= GOODS) value = WIN + depth;
        else if (lostBad[foe] >= GOODS) value = -WIN - depth;
        else value = -search(world, foe, depth - 1, -beta, -alpha);
        counts[foe]--;
        sq[t] = to;
    } else value = -search(world, foe, depth - 1, -beta, -alpha);
    board[to] = t;
    board[from] = id;
    sq[id] = from;
    return value;
}

// 確からしさに沿って、相手の隠れた駒の正体を仮に決める（良いおばけの数は合わせる）
function sampleWorld(view, probs, random) {
    const foe = 1 - view.you;
    const goods = GOODS - view.lost[foe].good;
    const hidden = view.pieces.filter(p => p.seat === foe && p.alive);
    const keyed = hidden.map(p => {
        const q = Math.min(0.999, Math.max(0.001, probs.get(p.id)));
        return [p.id, Math.log(random() || 1e-9) / (q / (1 - q))];
    }).sort((a, b) => b[1] - a[1]);
    const chosen = new Set(keyed.slice(0, goods).map(k => k[0]));
    return {
        board: [...view.board],
        sq: view.pieces.map(p => p.sq),
        owner: view.pieces.map(p => p.seat),
        good: view.pieces.map(p => (p.seat === foe && p.alive ? chosen.has(p.id) : p.type === GOOD)),
        lostGood: view.lost.map(l => l.good),
        lostBad: view.lost.map(l => l.bad)
    };
}

function strongScores(view, random) {
    const probs = inferGood(view);
    const moves = view.moves.filter(m => m.to >= 0);
    const totals = moves.map(() => 0);
    for (let n = 0; n < SEARCH.worlds; n++) {
        const world = sampleWorld(view, probs, random);
        moves.forEach((m, i) => {
            const value = tryMove(world, view.you, view.board[m.from], m.from, m.to, SEARCH.depth, -WIN * 2, WIN * 2);
            // 勝ち負けは、ほかの値をつぶさない大きさにそろえる
            totals[i] += Math.max(-300, Math.min(300, value));
        });
    }
    // 盤の上の位置どりの値（evaluate）も少し足して、同じ読みの値の手を選び分ける
    const near = new Map(scoreMoves(view, 'strong').map(s => [s.move, s.value]));
    return moves.map((move, i) => ({ move, value: totals[i] / SEARCH.worlds + Math.max(-300, Math.min(300, near.get(move))) * SEARCH.shape }));
}

// 並べ方：良いおばけを4個選ぶ。やさしい以外は、奥（手前の段）に良いおばけを多めに置く
function chooseSetup(level, random) {
    const weight = (i) => (level === 'easy' ? 1 : i >= 4 ? 1.8 : (i === 0 || i === 3 ? 1.2 : 0.8));
    const rest = Array.from({ length: EACH }, (_, i) => i);
    const good = [];
    while (good.length < GOODS) {
        let r = random() * rest.reduce((s, i) => s + weight(i), 0);
        const at = rest.findIndex(i => (r -= weight(i)) <= 0);
        good.push(...rest.splice(at < 0 ? rest.length - 1 : at, 1));
    }
    return good.sort((a, b) => a - b);
}

export function decide(view, level = 'normal', salt = 0) {
    level = normalizeLevel(level);
    const random = cpuRandom(salt, view);
    if (view.canSetup) return { type: 'setup', good: chooseSetup(level, random) };
    if (!view.moves.length) return null;
    const command = ({ from, to }) => ({ type: 'move', from, to });
    const exit = view.moves.find(m => m.to < 0);
    if (exit) return command(exit);
    if (level === 'easy') return command(view.moves[Math.floor(random() * view.moves.length)]);
    let best = null;
    let bestValue = -Infinity;
    for (const { move, value } of level === 'strong' ? strongScores(view, random) : scoreMoves(view, level)) {
        const total = value + random() * WEIGHTS[level].noise;
        if (total > bestValue) {
            bestValue = total;
            best = move;
        }
    }
    return command(best);
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return decide(createGameView(game, seat), 'strong', game.options.seed + 1);
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game, seat = cpuActor(game)) {
    if (game.isOver() || seat === null || !game.players[seat]?.isCPU) return false;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal', game.options.seed);
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = view.canSetup ? { type: 'setup', good: [0, 1, 2, 3] } : { type: 'move', ...view.moves[0] };
    return game.applyCommand(seat, fallback);
}

