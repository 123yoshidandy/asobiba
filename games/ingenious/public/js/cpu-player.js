/**
 * CPU の判断（DOM に依存しない）
 * chooseCommand はビュー（自分の手札・盤・全員の得点）だけを見て決める。ほかの人の手札や袋の並びはのぞかない
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。迷いは、ゲームが持つ cpuSalt と状態から作った別の乱数で決める
 *
 * ふつう
 * - 伸び：得点を低い順に並べ、低いものほど重く数えた値（WEIGHTS）がどれだけ上がるか。いちばん低い色を伸ばす手ほどよい
 * - インジーニアス（もう1枚置ける）に届く手は、さらに高く見る
 * - ふさぐ：見込みのよい手について、置いたあとに相手が伸ばせる量（空いたマスに相手のいちばん低い色を置いたときの最大の点）が
 *   どれだけ減るかを足す。相手の伸びを止める手が選ばれる
 * - 取り替えられるときは、いつも取り替える
 * つよい：ふつうの見積もりから、揺れをなくし、重みの差をなだらかにし（STRONG_WEIGHTS）、ふさぐ量を全部の手について見て、
 *        見込みのよい8手は、残りの手札で次の番に伸ばせる量（自分の1手先）も足す。2人戦と3人戦では、その8手を、見えていないタイルで
 *        相手の手札と袋を何通りも作り直し、数手番先まで欲張りどうしで打ち進めて、点の差がいちばんよくなる手にする
 * やさしい：85% はでたらめな手（取り替えも半々）、15% だけふつうの手
 */

import { createRandom, hashSeed } from './random.js';
import { createGameView } from './game-view.js';
import { COLOR_ORDER, allTiles, HAND_SIZE } from './colors.js';
import { CELLS, CELL_COUNT, NEIGHBORS } from './board.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）。grow は比べる相手なので、そのまま通す
export const normalizeLevel = createNormalizeLevel({ extraIds: ['grow'] });
const SENSIBLE = 0.15;   // やさしいが、ふつうの手を選ぶ割合
const WEIGHTS = [16, 6, 3, 1.5, 0.8, 0.4]; // 低い色から順の重み
const BONUS_VALUE = 30;  // インジーニアス1回の値
const SHORTLIST = 24;    // ふさぐ量まで見る手の数
const BLOCK_WEIGHT = 0.3;
const STRONG_FOLLOW = 8;   // つよい：次の番まで見る手の数
const FOLLOW_WEIGHT = 0.4; // 自分の次の伸びの重み
// つよいは、重みの差をなだらかにして（いちばん低い色だけに偏らない）、対戦でふつうに勝ち越した値を使う
const STRONG_WEIGHTS = [8, 4, 2.5, 1.5, 1, 0.6];
// つよいの試し打ち。2人戦と3人戦だけで使う（4人戦とペア戦は、1手の見積もりと自分の1手先で選ぶ）
// 値は作り直す回数。CPU が続けて打つ時間を抑えるため、3人戦は少し減らす
const SAMPLES = { 2: 48, 3: 40 };
const DEPTH = 8;          // 自分の手のあと、何手番先まで打ち進めるか（手番の切り替わりの数）
const NOISE = 0.5;        // 試し打ちの中の迷い
const WIN_VALUE = 40;     // 試し打ちで終局まで進んだときの、勝ち負けの値
const STATIC_WEIGHT = 0.1; // 1手の見積もりを混ぜる割合

// ---- 盤の計算（ビューから） ----

const open = (view, cell) => cell >= 0 && CELLS[cell].ring <= view.radius && view.board[cell] === null;

// a に color を置いたときの点（b の向きは数えない）
function linePoints(board, a, b, color) {
    let points = 0;
    for (let d = 0; d < 6; d++) {
        let c = NEIGHBORS[a][d];
        if (c === b) continue;
        while (c >= 0 && board[c] === color) {
            points++;
            c = NEIGHBORS[c][d];
        }
    }
    return points;
}

// 置ける2マスの組（[a, b]。同じ組を2回数えないよう、向き 0〜2 だけ）
export function placements(view, seat = view.you) {
    const first = view.players[seat].placed === 0 && view.freeSymbols.length > 0;
    const near = first ? new Set(view.freeSymbols.flatMap(s => NEIGHBORS[s])) : null;
    const out = [];
    for (let a = 0; a < CELL_COUNT; a++) {
        if (!open(view, a)) continue;
        for (let d = 0; d < 3; d++) {
            const b = NEIGHBORS[a][d];
            if (!open(view, b)) continue;
            if (near && !near.has(a) && !near.has(b)) continue;
            out.push([a, b]);
        }
    }
    return out;
}

// 手番の人が打てる手（{ tile, cells, gains }）
export function legalMoves(view) {
    const me = view.players[view.you];
    const seen = new Set();
    const tiles = me.hand.filter(t => {
        const key = [...t].sort().join(',');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
    const moves = [];
    for (const [a, b] of placements(view)) {
        for (const t of tiles) {
            const orders = t[0] === t[1] ? [t] : [t, [t[1], t[0]]];
            for (const tile of orders) {
                const gains = {};
                gains[tile[0]] = (gains[tile[0]] ?? 0) + linePoints(view.board, a, b, tile[0]);
                gains[tile[1]] = (gains[tile[1]] ?? 0) + linePoints(view.board, b, a, tile[1]);
                moves.push({ tile, cells: [a, b], gains });
            }
        }
    }
    return moves;
}

// 低い色ほど重く数えた値
export function utility(scores, w = WEIGHTS) {
    return COLOR_ORDER.map(c => scores[c]).sort((x, y) => x - y).reduce((s, v, i) => s + v * w[i], 0);
}

// 色ごとの重み（その人の得点で、低い順の重み）
function rankWeights(scores) {
    const order = [...COLOR_ORDER].sort((x, y) => scores[x] - scores[y]);
    return Object.fromEntries(order.map((c, i) => [c, WEIGHTS[i]]));
}

// 盤のどこかに color を置いたときの、いちばん多い点（色ごと）
function opportunity(view, board) {
    const best = Object.fromEntries(COLOR_ORDER.map(c => [c, 0]));
    for (let x = 0; x < CELL_COUNT; x++) {
        if (!(CELLS[x].ring <= view.radius && board[x] === null)) continue;
        // となりに置ける空きがないマスには置けない
        if (!NEIGHBORS[x].some(nb => nb >= 0 && CELLS[nb].ring <= view.radius && board[nb] === null)) continue;
        const sum = {};
        for (let d = 0; d < 6; d++) {
            let c = NEIGHBORS[x][d];
            const color = c >= 0 ? board[c] : null;
            if (!color) continue;
            let k = 0;
            while (c >= 0 && board[c] === color) {
                k++;
                c = NEIGHBORS[c][d];
            }
            sum[color] = (sum[color] ?? 0) + k;
        }
        Object.entries(sum).forEach(([color, v]) => { if (v > best[color]) best[color] = v; });
    }
    return best;
}

// ---- 手を選ぶ（ビューだけを見る） ----

// rand を渡さないときの迷い。見えている局面から作るので、同じ局面なら同じ手を選ぶ
function viewRandom(view) {
    const s = JSON.stringify(view);
    return createRandom(hashSeed(s));
}

export function chooseCommand(view, level = 'normal', rand = viewRandom(view)) {
    level = normalizeLevel(level);
    // やさしい：ほとんどでたらめ。15% だけふつうの手
    if (level === 'easy') level = rand() < SENSIBLE ? 'normal' : 'random';
    if (view.phase === 'swap') {
        const swap = level === 'random' ? rand() < 0.5 : true;
        return { type: swap ? 'swap' : 'keep' };
    }
    if (view.phase !== 'place') return null;
    const moves = legalMoves(view);
    if (!moves.length) return null;
    let move;
    if (level === 'random') {
        move = moves[Math.floor(rand() * moves.length)];
    } else {
        // grow は、ふさぐ効き目を測るための比べる相手（伸ばすだけ。画面からは選べない）
        move = chooseNormal(view, moves, rand, level !== 'grow', level === 'strong');
    }
    return { type: 'place', tile: move.tile, cells: move.cells };
}

function chooseNormal(view, moves, rand, blocking = true, strong = false) {
    const side = view.sides[view.players[view.you].side];
    const W = strong ? STRONG_WEIGHTS : WEIGHTS;
    const base = utility(side.scores, W);
    const scored = moves.map(m => {
        const after = { ...side.scores };
        let bonus = 0;
        Object.entries(m.gains).forEach(([c, v]) => {
            const before = after[c];
            after[c] = Math.min(view.maxScore, before + v);
            view.bonusAt.forEach(mark => { if (before < mark && after[c] >= mark) bonus++; });
        });
        return { m, score: utility(after, W) - base + bonus * BONUS_VALUE + (strong ? 0 : rand() * 0.5) };
    }).sort((x, y) => y.score - x.score);
    // 相手の伸びをふさぐ量を、見込みのよい手だけで比べる
    const opponents = view.sides.filter((s, i) => i !== view.players[view.you].side);
    if (!opponents.length || !blocking) return scored[0].m;
    const weights = opponents.map(s => rankWeights(s.scores));
    const before = opportunity(view, view.board);
    let best = null;
    const ranked = [];
    for (const x of scored.slice(0, strong ? scored.length : SHORTLIST)) {
        const board = [...view.board];
        board[x.m.cells[0]] = x.m.tile[0];
        board[x.m.cells[1]] = x.m.tile[1];
        const after = opportunity(view, board);
        let block = 0;
        weights.forEach(w => COLOR_ORDER.forEach(c => { block += w[c] * (before[c] - after[c]); }));
        const score = x.score + BLOCK_WEIGHT * block / opponents.length;
        ranked.push({ ...x, score, board });
        if (!best || score > best.score) best = { m: x.m, score };
    }
    if (!strong) return best.m;
    // つよい：見込みのよい手について、残りの手札で次の番に伸ばせる量（自分の1手先）も足す
    ranked.sort((a, b) => b.score - a.score);
    const candidates = ranked.slice(0, STRONG_FOLLOW)
        .map(x => ({ m: x.m, score: x.score + FOLLOW_WEIGHT * followUp(view, x, side.scores) }))
        .sort((a, b) => b.score - a.score);
    return SAMPLES[view.players.length] ? rollout(view, candidates) : candidates[0].m;
}

// その手を打ったあと、残りの手札で次の番に伸ばせる量（いちばんよい手の、低い色ほど重く数えた伸び）
function followUp(view, x, scores) {
    const me = view.players[view.you];
    const hand = [...me.hand];
    const used = hand.findIndex(t => (t[0] === x.m.tile[0] && t[1] === x.m.tile[1]) || (t[0] === x.m.tile[1] && t[1] === x.m.tile[0]));
    if (used >= 0) hand.splice(used, 1);
    if (!hand.length) return 0;
    const after = { ...scores };
    Object.entries(x.m.gains).forEach(([c, v]) => { after[c] = Math.min(view.maxScore, after[c] + v); });
    const next = { ...view, board: x.board, players: view.players.map((p, i) => (i === view.you ? { ...p, hand, placed: p.placed + 1 } : p)) };
    const base = utility(after, STRONG_WEIGHTS);
    let best = 0;
    for (const m of legalMoves(next)) {
        const a2 = { ...after };
        Object.entries(m.gains).forEach(([c, v]) => { a2[c] = Math.min(view.maxScore, a2[c] + v); });
        const g = utility(a2, STRONG_WEIGHTS) - base;
        if (g > best) best = g;
    }
    return best;
}

// ---- つよいの試し打ち ----
// 色は COLOR_ORDER の番号、盤は Int8Array（-1 空き、-2 使う範囲の外）で持つ。
// totals[x * 6 + 色] は、空きマス x にその色を置いたときの点（となりの空きマスの向きは点にならないので、もう1つのマスによらない）

const colorIndex = (t) => [COLOR_ORDER.indexOf(t[0]), COLOR_ORDER.indexOf(t[1])];
const sameColors = (t, a, b) => (t[0] === a && t[1] === b) || (t[0] === b && t[1] === a);

function totalsAt(board, x, totals) {
    totals.fill(0, x * 6, x * 6 + 6);
    for (let d = 0; d < 6; d++) {
        let c = NEIGHBORS[x][d];
        if (c < 0 || board[c] < 0) continue;
        const color = board[c];
        while (c >= 0 && board[c] === color) {
            totals[x * 6 + color]++;
            c = NEIGHBORS[c][d];
        }
    }
}

// マス x に色を置き、まっすぐ見通せる空きマスの点を数え直す
function paint(sim, x, color) {
    sim.board[x] = color;
    for (let d = 0; d < 6; d++) {
        let c = NEIGHBORS[x][d];
        while (c >= 0 && sim.board[c] >= 0) c = NEIGHBORS[c][d];
        if (c >= 0 && sim.board[c] === -1) totalsAt(sim.board, c, sim.totals);
    }
}

// 手札の hand[index] を x・y に置いて得点する。sim.extra は、上限に届いた（もう1枚置ける）色の数
function simPlay(sim, player, index, x, y, a, b) {
    const scores = sim.scores[player.side];
    const gainA = sim.totals[x * 6 + a];
    const gainB = sim.totals[y * 6 + b];
    sim.extra = 0;
    const add = (color, gain) => {
        const before = scores[color];
        scores[color] = Math.min(sim.max, before + gain);
        if (before < sim.max && scores[color] >= sim.max) sim.extra++;
    };
    if (a === b) add(a, gainA + gainB);
    else {
        add(a, gainA);
        add(b, gainB);
    }
    paint(sim, x, a);
    paint(sim, y, b);
    if (index >= 0) player.hand.splice(index, 1);
}

// 低い色ほど重く数えた伸びが、いちばん大きい置き方を打つ。置けなければ false
function greedy(sim, player, rand) {
    const scores = sim.scores[player.side];
    const weight = new Array(6);
    [0, 1, 2, 3, 4, 5].sort((a, b) => scores[a] - scores[b]).forEach((c, i) => { weight[c] = STRONG_WEIGHTS[i]; });
    const { board, totals, pairs } = sim;
    const value = new Float64Array(6 * CELL_COUNT);
    for (let x = 0; x < CELL_COUNT; x++) {
        if (board[x] !== -1) continue;
        for (let c = 0; c < 6; c++) {
            const room = sim.max - scores[c];
            const gain = totals[x * 6 + c];
            value[x * 6 + c] = gain > room ? room * weight[c] + (room > 0 ? 10 : 0) : gain * weight[c];
        }
    }
    let best = -Infinity;
    let pick = null;
    for (let k = 0; k < pairs.length; k += 2) {
        const x = pairs[k];
        const y = pairs[k + 1];
        if (board[x] !== -1 || board[y] !== -1) continue;
        for (let i = 0; i < player.hand.length; i++) {
            const t = player.hand[i];
            const v = value[x * 6 + t[0]] + value[y * 6 + t[1]] + rand() * NOISE;
            if (v > best) {
                best = v;
                pick = [i, x, y, t[0], t[1]];
            }
        }
    }
    if (!pick) return false;
    simPlay(sim, player, ...pick);
    return true;
}

function refillSim(sim, player) {
    while (player.hand.length < HAND_SIZE && sim.next < sim.bag.length) player.hand.push(sim.bag[sim.next++]);
}

// 取り替え（できるならいつも）と補充をして、次の人へ。だれも手札がなければ false
function passTurn(sim) {
    const player = sim.players[sim.current];
    const scores = sim.scores[player.side];
    const low = Math.min(...scores);
    if (sim.bag.length - sim.next >= HAND_SIZE && !player.hand.some(t => scores[t[0]] === low || scores[t[1]] === low)) {
        const old = player.hand;
        player.hand = [];
        refillSim(sim, player);
        sim.bag.push(...old);
    }
    refillSim(sim, player);
    for (let k = 1; k <= sim.players.length; k++) {
        const next = (sim.current + k) % sim.players.length;
        if (sim.players[next].hand.length) {
            sim.current = next;
            return true;
        }
    }
    return false;
}

const hasRoom = ({ board, pairs }) => {
    for (let k = 0; k < pairs.length; k += 2) if (board[pairs[k]] === -1 && board[pairs[k + 1]] === -1) return true;
    return false;
};

function compareSorted(a, b) {
    const x = [...a].sort((p, q) => p - q);
    const y = [...b].sort((p, q) => p - q);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
}

const simUtility = (scores) => [...scores].sort((x, y) => x - y).reduce((s, v, i) => s + v * STRONG_WEIGHTS[i], 0);

// candidates：{ m, score }。同じ作り直しと同じ迷いで打ち進めて比べる
function rollout(view, candidates) {
    const me = view.you;
    const mySide = view.players[me].side;
    const board = new Int8Array(CELL_COUNT);
    for (let i = 0; i < CELL_COUNT; i++) board[i] = CELLS[i].ring > view.radius ? -2 : view.board[i] === null ? -1 : COLOR_ORDER.indexOf(view.board[i]);
    const totals = new Int16Array(CELL_COUNT * 6);
    const pairList = [];
    for (let x = 0; x < CELL_COUNT; x++) {
        if (board[x] === -1) totalsAt(board, x, totals);
        if (board[x] !== -2) NEIGHBORS[x].forEach(y => { if (y >= 0 && board[y] !== -2) pairList.push(x, y); });
    }
    const pairs = Int16Array.from(pairList);
    // 見えていないタイル：全部から、置かれたものと自分の手札を除く（袋の並びと、ほかの人の手札は見ない）
    const unseen = allTiles().map(colorIndex);
    [...view.tiles.map(t => t.colors), ...view.players[me].hand].forEach(t => {
        const [a, b] = colorIndex(t);
        const k = unseen.findIndex(u => sameColors(u, a, b));
        if (k >= 0) unseen.splice(k, 1);
    });
    const rand = createRandom(hashSeed(JSON.stringify([view.board, view.players[me].hand, view.turnNumber, view.bagCount])));
    const samples = SAMPLES[view.players.length];
    const sums = candidates.map(() => 0);
    for (let s = 0; s < samples; s++) {
        const bag = [...unseen];
        for (let i = bag.length - 1; i > 0; i--) {
            const j = Math.floor(rand() * (i + 1));
            [bag[i], bag[j]] = [bag[j], bag[i]];
        }
        let next = 0;
        const hands = view.players.map((p, i) => (i === me ? p.hand.map(colorIndex) : bag.slice(next, next += p.handCount)));
        const seed = Math.floor(rand() * 2 ** 32);
        candidates.forEach(({ m }, index) => {
            const noise = createRandom(seed);
            const sim = {
                board: board.slice(), totals: totals.slice(), pairs, bag: [...bag], next, max: view.maxScore, current: me, extra: 0,
                scores: view.sides.map(side => COLOR_ORDER.map(c => side.scores[c])),
                players: view.players.map((p, i) => ({ side: p.side, hand: [...hands[i]] }))
            };
            const [a, b] = colorIndex(m.tile);
            const own = sim.players[me];
            simPlay(sim, own, own.hand.findIndex(t => sameColors(t, a, b)), m.cells[0], m.cells[1], a, b);
            let bonus = (view.bonus ?? 0) + sim.extra;
            let over = false;
            for (let turns = 0; ;) {
                if (!hasRoom(sim) || sim.scores.some(scores => scores.every(v => v >= sim.max))) {
                    over = true;
                    break;
                }
                if (bonus > 0 && sim.players[sim.current].hand.length) bonus--;
                else {
                    bonus = 0;
                    if (!passTurn(sim)) {
                        over = true;
                        break;
                    }
                    if (++turns >= DEPTH) break;
                }
                if (!greedy(sim, sim.players[sim.current], noise)) {
                    over = true;
                    break;
                }
                bonus += sim.extra;
            }
            const mine = sim.scores[mySide];
            const others = sim.scores.filter((_, i) => i !== mySide);
            let value = simUtility(mine) - others.reduce((sum, o) => sum + simUtility(o), 0) / others.length;
            if (over) value += WIN_VALUE * Math.sign(Math.min(...others.map(o => compareSorted(mine, o))));
            sums[index] += value;
        });
    }
    let best = null;
    candidates.forEach((c, i) => {
        const value = sums[i] / samples + STATIC_WEIGHT * c.score;
        if (!best || value > best.value) best = { value, m: c.m };
    });
    return best.m;
}

// CPU 用の乱数（ゲームの乱数とは別）
export const cpuRandom = (game, seat) => createRandom((game.cpuSalt ^ Math.imul(game.commands.length + 1, 0x9E3779B1) ^ Math.imul(seat + 1, 0x85EBCA6B)) >>> 0);

// ---- 進める ----

export function nextCpuSeat(game) {
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export function isCpuTurn(game) {
    return !game.isOver() && nextCpuSeat(game) !== null;
}

// 操作を待っている CPU に1手打たせる。思わぬ選択を求められたら、いちばん単純な手で進める
export function runCpuStep(game, seat = nextCpuSeat(game), level) {
    if (seat === null) return null;
    const view = createGameView(game, seat);
    const command = chooseCommand(view, level ?? game.players[seat].cpuLevel ?? 'normal', cpuRandom(game, seat));
    if (command && game.applyCommand(seat, command)) return command;
    if (game.phase === 'swap') return game.applyCommand(seat, { type: 'keep' }) ? { type: 'keep' } : null;
    const [cells] = placements(view, seat);
    const fallback = { type: 'place', tile: game.players[seat].hand[0], cells };
    return game.applyCommand(seat, fallback) ? fallback : null;
}

// ヒント：人の番に、CPU（いちばん強い設定）が選ぶ手を返す。CPU と同じく、その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (!(!game.isOver() && game.actors().includes(seat))) return null;
    return chooseCommand(createGameView(game, seat), 'normal', cpuRandom(game, seat));
}
