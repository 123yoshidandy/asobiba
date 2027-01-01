/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビューだけを見て決める（札を隠す遊び方では、相手の伏せた札を知らない）
 * 伏せた札があるときは、見えていないカードから相手の手札を何通りか当てはめて読み、手ごとの点を平均する
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。同じ点の手の選び分けは、ビューから作った別の乱数で決める
 *
 * 読み：アルファベータ法のミニマックス（ネガマックス）。読む深さは手の数で決め、時間では打ち切らない（端末の速さで手が変わらないように）
 * - やさしい：85% は合法手から無作為。残りの 15% だけ、2手（自分の手と相手の返し）読んで、点に大きな迷いを足して選ぶ
 * - ふつう：3手。ただし見落としが多い（たいていは点を使わず、負けが決まらない手から無作為に指す。勝ちが読めたときは読みに任せる）
 * - つよい：必ず5手まで読み、そのあとは読んだ局面の数が上限（NODE_LIMIT）に届くまで、1手ずつ深くする（8手まで）
 *   1手ずつ深くするとき、前の読みで良かった手から試す。上限に届いた読みは捨て、その前の深さの答えを使う
 * 勝ちは早いほど、負けは遅いほど良いとする。千日手の引き分けは読まない（局面の点で選ぶ）
 *
 * 局面の点（手番の側から見る）：弟子1つ 100。師匠が相手の神殿の門に近いほど、また相手の師匠に近いほどよい。
 * 動ける手の数（両者の手札）、前に出た弟子、相手の駒に効いているマスを少し足す
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { CARDS, CARD_IDS, CELLS, TEMPLE, legalMoves, applyMove, isMaster, rowOf, colOf, target, CPU_LEVELS, normalizeLevel } from './rules.js';

export { CPU_LEVELS, normalizeLevel };
// やさしいは、ほとんど合法手から無作為に選ぶ。この割合だけ、2手読みで選ぶ
export const EASY_SENSIBLE = 0.15;
export const DEPTH = { easy: { min: 2, max: 2 }, normal: { min: 3, max: 3 }, strong: { min: 5, max: 8 } };
export const NODE_LIMIT = 150000;
const ABORT = Symbol('abort');
export const WIN = 100000;
// 伏せた札があるとき：当てはめる回数・読む深さ・平均するときの点の上限（1通りの負けに引きずられすぎないように）
export const HIDDEN = { easy: { samples: 2, depth: 2 }, normal: { samples: 4, depth: 3 }, strong: { samples: 10, depth: 4 } };
const HIDDEN_CAP = 3000;

// 点の重み（scripts/cpu-match.mjs で勝率を比べて決めた）
// slip：ふつうが読みの良し悪しを使わず、負けが決まらない手から無作為に選ぶ割合
export const TUNING = { student: 100, templeNear: 6, mobility: 2, advance: 3, threat: 8, noise: 60, slip: 0.8 };

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.you + 1, 0x85EBCA6B);
    view.board.forEach((p, i) => { if (p) seed = Math.imul(seed ^ (p * 31 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

const dist = (a, b) => Math.max(Math.abs(rowOf(a) - rowOf(b)), Math.abs(colOf(a) - colOf(b)));

// 行き先の表：TARGETS[席][カード][マス] = 行ける先のマスの配列（盤の外は除く）。読みの中で何度も使うので、最初に作っておく
const TARGETS = [0, 1].map(seat => Object.fromEntries(Object.entries(CARDS).map(([id, card]) => [id,
    Array.from({ length: CELLS }, (_, from) => card.moves.map(d => target(seat, from, d)).filter(to => to >= 0))])));

// 席 s の、動ける手の数と、相手の駒に効いている数（師匠は3、弟子は1と数える）
function reach(board, hands, s) {
    let moves = 0;
    let hits = 0;
    for (let k = 0; k < 2; k++) {
        const table = TARGETS[s][hands[s][k]];
        for (let from = 0; from < CELLS; from++) {
            const p = board[from];
            if (!p || ((p - 1) >> 1) !== s) continue;
            const list = table[from];
            for (let i = 0; i < list.length; i++) {
                const q = board[list[i]];
                if (!q) moves++;
                else if (((q - 1) >> 1) !== s) {
                    moves++;
                    hits += (q === 2 || q === 4) ? 3 : 1;
                }
            }
        }
    }
    return { moves, hits };
}

// seat から見た局面の点
export function evaluate(state, seat) {
    const other = 1 - seat;
    const { board } = state;
    const master = [-1, -1];
    const count = [0, 0];
    const advance = [0, 0];
    for (let sq = 0; sq < CELLS; sq++) {
        const p = board[sq];
        if (!p) continue;
        const s = (p - 1) >> 1;
        if (p === 2 || p === 4) master[s] = sq;
        else {
            count[s]++;
            advance[s] += s === 0 ? 4 - rowOf(sq) : rowOf(sq);
        }
    }
    if (master[other] < 0) return WIN;
    if (master[seat] < 0) return -WIN;
    let score = TUNING.student * (count[seat] - count[other]);
    score += TUNING.templeNear * (dist(master[other], TEMPLE[seat]) - dist(master[seat], TEMPLE[other]));
    score += TUNING.advance * (advance[seat] - advance[other]) / 4;
    const mine = reach(board, state.hands, seat);
    const theirs = reach(board, state.hands, other);
    score += TUNING.mobility * (mine.moves - theirs.moves) / 2;
    // 相手の駒に効いているマス（手番の側は次に取れる。相手の効きは脅し）
    score += TUNING.threat * (mine.hits - theirs.hits * 0.5);
    return score;
}

// 勝ちになる手（相手の師匠を取る・神殿の門に入る）と取る手を先に試す
function ordered(state, seat, moves, first) {
    const other = 1 - seat;
    const key = (m) => {
        if (first && m.card === first.card && m.from === first.from && m.to === first.to) return -1000;
        const victim = state.board[m.to];
        if (isMaster(victim)) return -900;
        if (isMaster(state.board[m.from]) && m.to === TEMPLE[other]) return -800;
        return victim ? -100 : 0;
    };
    return [...moves].sort((a, b) => key(a) - key(b));
}

// ここから読みの本体。速さのため、盤と手札を数の並びで1つだけ持ち、指しては戻す（局面の写しを作らない）
// 手の並び（カードの順・元のマスの順・動きの順、取る手を先に）も、点の式も、evaluate・ordered・applyMove と同じ
const CARD_INDEX = new Map(CARD_IDS.map((id, i) => [id, i]));
// TO[(席 * カードの数 + カード) * マスの数 + 元] からの行き先
const TO = [0, 1].flatMap(seat => CARD_IDS.flatMap(id => TARGETS[seat][id].map(list => Int8Array.from(list))));
const toList = (seat, card, from) => TO[(seat * CARD_IDS.length + card) * CELLS + from];
const ROW = Int8Array.from({ length: CELLS }, (_, sq) => rowOf(sq));
const DIST = Int8Array.from({ length: CELLS * CELLS }, (_, i) => dist(Math.floor(i / CELLS), i % CELLS));

const board = new Int8Array(CELLS);
const hand = new Int8Array(4);          // 席 × 2 + 何枚目か
let side = 0;                           // 脇のカード
const PASS = 2 * CELLS * CELLS;         // 手の番号：何枚目 × 625 + 元 × 25 + 先。動けないときは PASS + 何枚目
const BUCKETS = 4;                      // 師匠を取る・門に入る・取る・そのほか
const lists = [];                       // 深さ（ply）ごとの手の置き場

function load(state) {
    for (let sq = 0; sq < CELLS; sq++) board[sq] = state.board[sq];
    for (let i = 0; i < 4; i++) hand[i] = CARD_INDEX.get(state.hands[i >> 1][i & 1]);
    side = CARD_INDEX.get(state.side);
}

// 席 s の動ける手の数（moves）と、相手の駒に効いている数（hits）を reached に書く
const reached = { moves: 0, hits: 0 };
function reachFast(s) {
    let moves = 0;
    let hits = 0;
    for (let k = 0; k < 2; k++) {
        const card = hand[s * 2 + k];
        for (let from = 0; from < CELLS; from++) {
            const p = board[from];
            if (!p || ((p - 1) >> 1) !== s) continue;
            const list = toList(s, card, from);
            for (let i = 0; i < list.length; i++) {
                const q = board[list[i]];
                if (!q) moves++;
                else if (((q - 1) >> 1) !== s) {
                    moves++;
                    hits += (q === 2 || q === 4) ? 3 : 1;
                }
            }
        }
    }
    reached.moves = moves;
    reached.hits = hits;
}

// evaluate と同じ点
function evaluateFast(seat) {
    const other = 1 - seat;
    let master0 = -1;
    let master1 = -1;
    let count0 = 0;
    let count1 = 0;
    let advance0 = 0;
    let advance1 = 0;
    for (let sq = 0; sq < CELLS; sq++) {
        switch (board[sq]) {
            case 1: count0++; advance0 += 4 - ROW[sq]; break;
            case 2: master0 = sq; break;
            case 3: count1++; advance1 += ROW[sq]; break;
            case 4: master1 = sq; break;
        }
    }
    const mineMaster = seat === 0 ? master0 : master1;
    const theirMaster = seat === 0 ? master1 : master0;
    if (theirMaster < 0) return WIN;
    if (mineMaster < 0) return -WIN;
    let score = TUNING.student * (seat === 0 ? count0 - count1 : count1 - count0);
    score += TUNING.templeNear * (DIST[theirMaster * CELLS + TEMPLE[seat]] - DIST[mineMaster * CELLS + TEMPLE[other]]);
    score += TUNING.advance * (seat === 0 ? advance0 - advance1 : advance1 - advance0) / 4;
    reachFast(seat);
    const myMoves = reached.moves;
    const myHits = reached.hits;
    reachFast(other);
    score += TUNING.mobility * (myMoves - reached.moves) / 2;
    score += TUNING.threat * (myHits - reached.hits * 0.5);
    return score;
}

// seat の手を、試す順に並べて返す
function movesFast(seat, ply) {
    const buckets = lists[ply] ??= Array.from({ length: BUCKETS }, () => []);
    for (let b = 0; b < BUCKETS; b++) buckets[b].length = 0;
    const temple = TEMPLE[1 - seat];
    for (let k = 0; k < 2; k++) {
        const card = hand[seat * 2 + k];
        for (let from = 0; from < CELLS; from++) {
            const p = board[from];
            if (!p || ((p - 1) >> 1) !== seat) continue;
            const master = p === 2 || p === 4;
            const list = toList(seat, card, from);
            for (let i = 0; i < list.length; i++) {
                const to = list[i];
                const q = board[to];
                if (q && ((q - 1) >> 1) === seat) continue;
                const bucket = q === 2 || q === 4 ? 0 : master && to === temple ? 1 : q ? 2 : 3;
                buckets[bucket].push((k * CELLS + from) * CELLS + to);
            }
        }
    }
    const out = buckets[0];
    for (let b = 1; b < BUCKETS; b++) for (let i = 0; i < buckets[b].length; i++) out.push(buckets[b][i]);
    if (!out.length) out.push(PASS, PASS + 1);
    return out;
}

// ネガマックス。戻り値は seat（手番の側）から見た点
function search(seat, depth, alpha, beta, ply, budget) {
    if (++budget.nodes > budget.limit) throw ABORT;
    if (depth === 0) return evaluateFast(seat);
    const moves = movesFast(seat, ply);
    let best = -Infinity;
    for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        const pass = m >= PASS;
        const slot = seat * 2 + (pass ? m - PASS : Math.floor(m / (CELLS * CELLS)));
        let from = 0;
        let to = 0;
        let captured = 0;
        let piece = 0;
        let win = false;
        if (!pass) {
            from = Math.floor(m / CELLS) % CELLS;
            to = m % CELLS;
            captured = board[to];
            piece = board[from];
            board[to] = piece;
            board[from] = 0;
            win = captured === 2 || captured === 4 || ((piece === 2 || piece === 4) && to === TEMPLE[1 - seat]);
        }
        const card = hand[slot];
        const before = side;
        hand[slot] = before;
        side = card;
        // 打ち切り（ABORT）のときは戻さない（次に読むときに load し直す）
        const score = win ? WIN - ply : -search(1 - seat, depth - 1, -beta, -alpha, ply + 1, budget);
        side = before;
        hand[slot] = card;
        if (!pass) {
            board[from] = piece;
            board[to] = captured;
        }
        if (score > best) best = score;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
    }
    return best;
}

// 伏せた札を当てはめて、手ごとの点を平均する。どの当てはめでも勝ち（負け）の手は、勝ち（負け）の点のまま
function scoreHidden(view, level) {
    const seen = new Set([view.side, ...view.hands.flat().filter(Boolean)]);
    const pool = CARD_IDS.filter(c => !seen.has(c));
    const random = cpuRandom({ ...view, ply: view.ply + 1000 });
    const { samples, depth } = HIDDEN[level] ?? HIDDEN.normal;
    const totals = new Map();
    let nodes = 0;
    for (let k = 0; k < samples; k++) {
        const rest = [...pool];
        const hands = view.hands.map(h => h.map(c => c ?? rest.splice(Math.floor(random() * rest.length), 1)[0]));
        const result = scoreMoves({ ...view, hands }, level, { exact: true, depth });
        nodes += result.nodes;
        result.scored.forEach(({ move, score }) => {
            const key = `${move.card},${move.from},${move.to}`;
            const t = totals.get(key) ?? { move, sum: 0, wins: 0, losses: 0 };
            t.sum += Math.max(-HIDDEN_CAP, Math.min(HIDDEN_CAP, score));
            if (score > WIN / 2) t.wins++;
            if (score < -WIN / 2) t.losses++;
            totals.set(key, t);
        });
    }
    const scored = [...totals.values()].map(t => ({
        move: t.move,
        score: t.wins === samples ? WIN : t.losses === samples ? -WIN : t.sum / samples
    }));
    return { scored, nodes, depth };
}

// 根の手それぞれの点（読みの深さ depth）。depth を渡すと、その深さだけを読む
export function scoreMoves(view, level = 'normal', { exact = false, depth = null } = {}) {
    level = normalizeLevel(level);
    if (view.hands.some(h => h.includes(null))) return scoreHidden(view, level);
    const seat = view.you;
    const state = { board: view.board, hands: view.hands, side: view.side };
    let moves = view.moves.length ? view.moves : view.hands[seat].map(card => ({ card, pass: true }));
    const { min, max } = depth ? { min: depth, max: depth } : DEPTH[level] ?? DEPTH.normal;
    const budget = { nodes: 0, limit: Infinity };
    let reached = 0;
    // ふつう・つよいは、一番良い手より 1 以上悪い手の点は上限だけ分かればよい（枝刈り）。やさしいは迷いを足すので、全部の点を正しく出す
    const margin = exact || level === 'easy' ? Infinity : 1;
    let scored = moves.map(m => ({ move: m, score: 0 }));
    // 1手ずつ深くして、前の読みで良かった手から試す（枝刈りが効く）
    for (let d = depth ?? (min > 2 ? 1 : min); d <= max; d++) {
        // 決めた深さまでは必ず読み切る。それより深い読みは、上限に届いたら捨てる
        budget.limit = d > min ? NODE_LIMIT : Infinity;
        const order = [...scored].sort((a, b) => b.score - a.score).map(s => s.move);
        let alpha = -Infinity;
        try {
            scored = ordered(state, seat, order, order[0]).map(m => {
                const r = applyMove(state, seat, m);
                if (!r.win) load(r.state);
                const score = r.win ? WIN : -search(1 - seat, d - 1, -Infinity, -alpha + margin, 1, budget);
                if (score > alpha) alpha = score;
                return { move: m, score };
            });
            reached = d;
        } catch (error) {
            if (error !== ABORT) throw error;
            break;
        }
        // 勝ちか負けが決まったら、それ以上読まない
        if (scored.some(x => x.score > WIN / 2) || scored.every(x => x.score < -WIN / 2)) break;
    }
    return { scored, nodes: budget.nodes, depth: reached };
}

// slip: false で見落としをしない（読みを確かめるテスト用）
export function chooseMove(view, level = 'normal', { slip = true } = {}) {
    level = normalizeLevel(level);
    const random = cpuRandom(view);
    if (level === 'easy' && random() >= EASY_SENSIBLE) {
        // 合法手から無作為（動けなければ、カードを脇と入れ替える）
        const moves = view.moves.length ? view.moves : view.hands[view.you].map(card => ({ card, pass: true }));
        return moves[Math.floor(random() * moves.length)];
    }
    // 見落とし。負けが決まる手を外すには、全部の手の正しい点が要る。勝ちが読めたときは、読みに任せる
    const missing = slip && level === 'normal' && random() < TUNING.slip;
    const { scored } = scoreMoves(view, level, { exact: missing });
    if (missing && !scored.some(s => s.score > WIN / 2)) {
        const safe = scored.filter(s => s.score > -WIN / 2);
        if (safe.length) return safe[Math.floor(random() * safe.length)].move;
    }
    const noise = level === 'easy' ? TUNING.noise : 0.5;
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ move, score }) => {
        // 勝ち負けの決まった手には迷いを足さない
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * noise);
        if (value > bestScore) {
            bestScore = value;
            best = move;
        }
    });
    return best;
}

export function decide(view, level = 'normal') {
    const move = chooseMove(view, level);
    if (!move) return null;
    return move.pass ? { type: 'pass', card: move.card } : { type: 'move', card: move.card, from: move.from, to: move.to };
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    // 思わぬ答えで断られたら、いちばん単純な手で進める
    const m = view.moves[0];
    const fallback = m ? { type: 'move', card: m.card, from: m.from, to: m.to } : { type: 'pass', card: view.hands[seat][0] };
    return game.applyCommand(seat, fallback);
}


// ヒント：人の番に、CPU（いちばん強い設定）が選ぶ手を返す。CPU と同じく、その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (!(!game.isOver() && game.current === seat)) return null;
    return decide(createGameView(game, seat), 'strong');
}
