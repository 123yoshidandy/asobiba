/**
 * CPU の判断（DOM に依存しない）
 * chooseCommand はビュー（氷・ペンギン・取った魚。どれも全員に見えている）だけを見て決める
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。迷いは、ゲームが持つ cpuSalt と状態から作った別の乱数で決める
 *
 * 形勢の見積もり（evaluate）：その人の値 ＝ 取った魚 ＋ 足もとの氷 ＋ 届く氷 ＋ 動けるペンギン
 * - 届く氷：各人のペンギンから、氷のとなりをたどる歩数（ほかのペンギンは通れない）を数え、いちばん近い人のものとみる
 *   ほかの人が1人も届かない氷（自分で囲った領域）は満額、競う氷は近さで割り引き、同じ近さなら分ける
 * - 動けるペンギンが多いほどよく、閉じ込められたペンギンは損とみる
 * - 比べるのは「自分の値 − ほかの人の中でいちばん高い値」
 *
 * ふつう：先を読む。自分の手をすべて試し、見込みのよい手をいくつか選んで、ほかの人が順に一番よい手（その人の見積もりで）を返し、
 *        自分がもう1手打ったあとの形勢で決める。自分の領域を囲う手と、相手を閉じ込める手が、見積もりの差として選ばれる
 *        置くときは、置いた後の形勢がいちばんよいマスに置く
 * つよい：2人戦は、自分と相手が交互に最善を打つとして3手先まで alpha-beta で読む（読む局面の数で打ち切る）。
 *        3人以上は、置くのも動かすのも、終局まで何度も打ってみて、勝ちやすかった手を選ぶ（モンテカルロ木探索。打ち切りは回数）
 * やさしい：置くのも動かすのも、ほとんど（85%）でたらめな合法手。15% だけふつうの手を選ぶ
 */

import { createRandom, hashSeed } from './random.js';
import { createGameView } from './game-view.js';
import { CELL_COUNT, NEIGHBORS, slides } from './board.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）。greedy は比べる相手なので、そのまま通す
export const normalizeLevel = createNormalizeLevel({ extraIds: ['greedy'] });
const SENSIBLE = 0.15;      // やさしいが、ふつうの手を選ぶ割合
const SHORTLIST = 5;        // 先を読む自分の手の数
const CONTEST_DECAY = 0.8;  // 競う氷を、歩数ごとに割り引く
const CONTEST_WEIGHT = 0.6; // 競う氷の重み

// ---- 写し（ビューから作る、軽い状態） ----

function fromView(view) {
    return {
        fish: [...view.fish],
        pens: view.penguins.map(p => ({ owner: p.owner, cell: p.cell })),
        got: view.players.map(p => p.fish),
        out: view.players.map(p => p.out),
        n: view.players.length,
        current: view.current
    };
}

const clone = (s) => ({ ...s, fish: [...s.fish], pens: s.pens.map(p => ({ ...p })), got: [...s.got], out: [...s.out] });

function occupiedSet(s) {
    const set = new Set();
    s.pens.forEach(p => { if (p.cell !== null) set.add(p.cell); });
    return set;
}

// その人の手（{ penguin, to }）
export function legalMoves(s, seat) {
    const occ = occupiedSet(s);
    const out = [];
    s.pens.forEach((p, i) => {
        if (p.owner !== seat || p.cell === null) return;
        slides(p.cell, c => s.fish[c] > 0, c => occ.has(c)).forEach(to => out.push({ penguin: i, to }));
    });
    return out;
}

// 手を打った写し。次の番の人まで進める（動けない人は抜ける）
function play(s, { penguin, to }) {
    const t = clone(s);
    const p = t.pens[penguin];
    t.got[p.owner] += t.fish[p.cell];
    t.fish[p.cell] = 0;
    p.cell = to;
    advance(t);
    return t;
}

function advance(t) {
    for (let k = 0; k < t.n; k++) {
        t.current = (t.current + 1) % t.n;
        if (t.out[t.current]) continue;
        if (legalMoves(t, t.current).length) return;
        // 抜ける：足もとの氷を取る
        t.pens.forEach(p => {
            if (p.owner !== t.current || p.cell === null) return;
            t.got[p.owner] += t.fish[p.cell];
            t.fish[p.cell] = 0;
            p.cell = null;
        });
        t.out[t.current] = true;
    }
}

// ---- 形勢 ----
// 先読みで何度も数えるので、作業用の配列を使い回す（中身は呼ぶたびに書き直す）

const SEATS = 4;
const INF = 99;
const DIST = Array.from({ length: SEATS }, () => new Uint8Array(CELL_COUNT));
const QUEUE = new Uint8Array(CELL_COUNT);
const TAKEN = new Uint8Array(CELL_COUNT);
const VALUE = new Float64Array(SEATS);
const AROUND = Int8Array.from(NEIGHBORS.flat()); // マス×6方向（盤の外は -1）
// 競う氷の重み（歩数ごと）
const WEIGHTS = Float64Array.from({ length: CELL_COUNT + 1 }, (_, d) => CONTEST_WEIGHT * CONTEST_DECAY ** (d - 1));

// 各人の値を VALUE に入れる。pos はペンギンのマス（なければ負の数）、owner は持ち主
function measure(n, fish, pos, owner, got, out) {
    const pens = pos.length;
    TAKEN.fill(0);
    for (let i = 0; i < pens; i++) if (pos[i] >= 0) TAKEN[pos[i]] = 1;
    for (let seat = 0; seat < n; seat++) {
        const d = DIST[seat].fill(INF);
        let tail = 0;
        let value = got[seat];
        for (let i = 0; i < pens; i++) {
            const c = pos[i];
            if (owner[i] === seat && c >= 0) {
                d[c] = 0;
                QUEUE[tail++] = c;
                value += fish[c]; // 足もとの氷は、いずれ取れる
            }
        }
        VALUE[seat] = value;
        for (let qi = 0; qi < tail; qi++) {
            const c = QUEUE[qi];
            const next = d[c] + 1;
            for (let k = c * 6; k < c * 6 + 6; k++) {
                const nb = AROUND[k];
                if (nb < 0 || fish[nb] <= 0 || TAKEN[nb] || d[nb] !== INF) continue;
                d[nb] = next;
                QUEUE[tail++] = nb;
            }
        }
    }
    for (let c = 0; c < CELL_COUNT; c++) {
        if (fish[c] <= 0 || TAKEN[c]) continue;
        let best = INF;
        let owners = 0; // いちばん近い人（ビット）
        let tied = 0;
        let reach = 0;
        for (let seat = 0; seat < n; seat++) {
            const d = DIST[seat][c];
            if (d === INF) continue;
            reach++;
            if (d < best) {
                best = d;
                owners = 1 << seat;
                tied = 1;
            } else if (d === best) {
                owners |= 1 << seat;
                tied++;
            }
        }
        if (!tied) continue;
        const add = fish[c] / tied * (reach === 1 ? 1 : WEIGHTS[best]);
        for (let seat = 0; seat < n; seat++) if (owners & (1 << seat)) VALUE[seat] += add;
    }
    // 動けるペンギン（閉じ込められたペンギンは、その先の魚を取れない）
    for (let i = 0; i < pens; i++) {
        const c = pos[i];
        const seat = owner[i];
        if (c < 0 || out[seat]) continue;
        let free = false;
        for (let k = c * 6; k < c * 6 + 6 && !free; k++) {
            const nb = AROUND[k];
            free = nb >= 0 && fish[nb] > 0 && !TAKEN[nb];
        }
        VALUE[seat] += free ? 1 : -1;
    }
}

// 直前に measure した値の、seat から見た形勢（自分 − ほかの人の最高）
function lead(n, seat) {
    let other = -Infinity;
    for (let i = 0; i < n; i++) if (i !== seat && VALUE[i] > other) other = VALUE[i];
    return VALUE[seat] - other;
}

const measureState = (s) => measure(s.n, s.fish, s.pens.map(p => p.cell ?? -1), s.pens.map(p => p.owner), s.got, s.out);

// 各人の値
export function values(s) {
    measureState(s);
    return Array.from(VALUE.subarray(0, s.n));
}

// seat から見た形勢（自分 − ほかの人の最高）
export function evaluate(s, seat) {
    measureState(s);
    return lead(s.n, seat);
}

// 1手だけ読んで、seat にとっていちばんよい手
function bestReply(s, seat) {
    let best = null;
    for (const m of legalMoves(s, seat)) {
        const score = evaluate(play(s, m), seat);
        if (!best || score > best.score) best = { move: m, score };
    }
    return best?.move ?? null;
}

// ---- 手を選ぶ（ビューだけを見る） ----

// rand を渡さないときの迷い。見えている局面から作るので、同じ局面なら同じ手を選ぶ
function viewRandom(view) {
    const s = JSON.stringify(view);
    return createRandom(hashSeed(s));
}

export function chooseCommand(view, level = 'normal', rand = viewRandom(view)) {
    const seat = view.you;
    level = normalizeLevel(level);
    // やさしい：ほとんどでたらめ。15% だけふつうの手
    if (level === 'easy') level = rand() < SENSIBLE ? 'normal' : 'random';
    // つよいの3人以上は、置くのも動かすのも、終局まで打ってみて決める
    if (level === 'strong' && view.players.length > 2 && ['place', 'move'].includes(view.phase)) return monteCarlo(view, rand);
    if (view.phase === 'place') {
        if (!view.placeable.length) return null;
        if (level === 'random') return { type: 'place', cell: view.placeable[Math.floor(rand() * view.placeable.length)] };
        return { type: 'place', cell: choosePlace(view, rand, level === 'strong') };
    }
    if (view.phase !== 'move') return null;
    const s = fromView(view);
    const moves = legalMoves(s, seat);
    if (!moves.length) return null;
    if (level === 'random') {
        const m = moves[Math.floor(rand() * moves.length)];
        return { type: 'move', penguin: m.penguin, to: m.to };
    }
    // greedy は、先を読む効き目を測るための比べる相手（1手だけ読む。画面からは選べない）
    if (level === 'greedy') return { type: 'move', ...bestReply(s, seat) };
    return { type: 'move', ...chooseMove(s, seat, moves, rand, level === 'strong') };
}

function choosePlace(view, rand, strong = false) {
    const s = fromView(view);
    const index = s.pens.findIndex(p => p.owner === view.you && p.cell === null);
    let best = null;
    for (const cell of view.placeable) {
        const t = clone(s);
        t.pens[index].cell = cell;
        // 置くときは、行ける先の多さも見る（まっすぐ動ける先の魚）
        const occ = occupiedSet(t);
        const reach = slides(cell, c => t.fish[c] > 0, c => occ.has(c)).reduce((sum, c) => sum + t.fish[c], 0);
        const score = evaluate(t, view.you) + reach * 0.15 + (strong ? 0 : rand() * 0.3);
        if (!best || score > best.score) best = { cell, score };
    }
    return best.cell;
}

// つよい（2人戦）：自分と相手が交互に最善を打つとして、alpha-beta で読む（打ち切りは時間ではなく、読んだ局面の数）
// 盤は軽い写し（下の「モンテカルロ木探索」と同じ形）にして読む
const SEARCH_NODES = 4000;
const SEARCH_BRANCH = 8;
const SEARCH_DEPTH = 3; // 奇数にする（最後が自分の手になる。偶数だと弱くなる）
function searchMove(s, seat, moves) {
    const root = {
        n: s.n,
        fish: [...s.fish],
        occupied: s.fish.map(() => false),
        pos: s.pens.map(p => p.cell ?? -1),
        owner: s.pens.map(p => p.owner),
        got: [...s.got],
        tiles: s.got.map(() => 0),
        out: [...s.out],
        current: s.current,
        placing: 0
    };
    root.pos.forEach(c => { if (c >= 0) root.occupied[c] = true; });
    const scoreOf = (t) => { measure(t.n, t.fish, t.pos, t.owner, t.got, t.out); return lead(t.n, seat); };
    const child = (t, m) => { const c = copyState(t); applyMove(c, m); return c; };
    let nodes = 0;
    // here は、この局面の seat から見た形勢
    const walk = (t, here, depth, alpha, beta) => {
        nodes++;
        if (depth === 0 || nodes > SEARCH_NODES || finished(t)) return here;
        const list = listMoves(t);
        if (!list.length) return here;
        const max = t.current === seat;
        // 最後の1手：読む局面を作って残さず、いちばんよい値だけを見る。数える局面は、よい順に読んだときと同じ
        if (depth === 1) {
            let top = max ? -Infinity : Infinity;
            for (const m of list) {
                const v = scoreOf(child(t, m));
                if (max ? v > top : v < top) top = v;
            }
            nodes += (max ? top >= beta : top <= alpha) ? 1 : Math.min(list.length, SEARCH_BRANCH);
            return top;
        }
        const kids = list.map(m => { const c = child(t, m); return { c, v: scoreOf(c) }; });
        kids.sort((a, b) => max ? b.v - a.v : a.v - b.v);
        let best = max ? -Infinity : Infinity;
        for (let i = 0; i < kids.length && i < SEARCH_BRANCH; i++) {
            const v = walk(kids[i].c, kids[i].v, depth - 1, alpha, beta);
            if (max) { if (v > best) best = v; if (best > alpha) alpha = best; } else { if (v < best) best = v; if (best < beta) beta = best; }
            if (alpha >= beta) break;
        }
        return best;
    };
    let best = null;
    for (const m of moves) {
        const t = child(root, m.penguin * 64 + m.to);
        const v = walk(t, scoreOf(t), SEARCH_DEPTH - 1, -Infinity, Infinity);
        if (!best || v > best.v) best = { m, v };
    }
    return best.m;
}

function chooseMove(s, seat, moves, rand, strong = false) {
    if (strong) return searchMove(s, seat, moves); // つよいの3人以上は、chooseCommand で monteCarlo に分かれる
    // 1手目をすべて見積もり、よいものを残す
    const first = moves.map(m => ({ m, t: play(s, m) }))
        .map(x => ({ ...x, score: evaluate(x.t, seat) + rand() * 0.05 }))
        .sort((a, b) => b.score - a.score)
        .slice(0, SHORTLIST);
    let best = null;
    for (const { m, t: start } of first) {
        // ほかの人が順に一番よい手を返し、自分の番まで進める。自分がもう1手打つ
        let t = start;
        for (let k = 0; k < s.n && t.current !== seat && !t.out.every(Boolean); k++) {
            const reply = bestReply(t, t.current);
            if (!reply) break;
            t = play(t, reply);
        }
        if (t.current === seat && !t.out[seat]) {
            const mine = bestReply(t, seat);
            if (mine) t = play(t, mine);
        }
        const score = evaluate(t, seat);
        if (!best || score > best.score) best = { m, score };
    }
    return best.m;
}

// ---- つよい（3人以上）：モンテカルロ木探索 ----
// 盤は全員に見えているので、ビューの局面から終局まで何度も打つ。木の中では、番の人が自分の勝ちやすい手を選ぶ（UCT）
// 手は「ペンギンの番号 × 64 ＋ 行き先」の整数。打ち切りは時間ではなく回数

const PLAYOUTS = { 3: 900, 4: 1200 }; // 人数ごとの、打ってみる回数
const EXPLORE = 0.35;    // 試していない手を試す度合い
const ROLLOUT_PICK = 3;  // 終局まで打つときは、でたらめな手をこの数だけ引いて、行き先の魚が多いものを打つ
const FISH_SHARE = 0.5;  // 点のうち、勝ち負けでなく魚の差で決める割合

// 各マスから、6方向のまっすぐの道
const RAYS = NEIGHBORS.map((around, c) => around.map((_, d) => {
    const ray = [];
    for (let x = NEIGHBORS[c][d]; x >= 0; x = NEIGHBORS[x][d]) ray.push(x);
    return ray;
}).filter(ray => ray.length));

function playoutState(view) {
    const occupied = new Array(view.fish.length).fill(false);
    view.penguins.forEach(p => { if (p.cell !== null) occupied[p.cell] = true; });
    const n = view.players.length;
    const placed = view.penguins.filter(p => p.cell !== null).length;
    const placing = view.phase === 'place' ? view.penguins.length - placed : 0;
    return {
        n,
        fish: [...view.fish],
        occupied,
        pos: view.penguins.map(p => p.cell ?? -1),
        owner: view.penguins.map(p => p.owner),
        got: view.players.map(p => p.fish),
        tiles: view.players.map(p => p.tiles),
        out: view.players.map(p => p.out),
        current: view.current,
        placing,
        first: (((view.current - placed) % n) + n) % n // 置き始めた人が、先に動かす
    };
}

const copyState = (s) => ({ ...s, fish: s.fish.slice(), occupied: s.occupied.slice(), pos: s.pos.slice(), got: s.got.slice(), tiles: s.tiles.slice(), out: s.out.slice() });
const finished = (s) => s.placing === 0 && s.out.every(Boolean);

function listMoves(s) {
    const list = [];
    if (s.placing > 0) {
        const i = s.owner.findIndex((o, k) => o === s.current && s.pos[k] < 0);
        s.fish.forEach((f, c) => { if (f === 1 && !s.occupied[c]) list.push(i * 64 + c); });
        return list;
    }
    for (let i = 0; i < s.pos.length; i++) {
        if (s.owner[i] !== s.current || s.pos[i] < 0) continue;
        for (const ray of RAYS[s.pos[i]]) {
            for (let k = 0; k < ray.length && s.fish[ray[k]] > 0 && !s.occupied[ray[k]]; k++) list.push(i * 64 + ray[k]);
        }
    }
    return list;
}

function take(s, i) {
    const c = s.pos[i];
    s.got[s.owner[i]] += s.fish[c];
    s.tiles[s.owner[i]] += 1;
    s.fish[c] = 0;
    s.occupied[c] = false;
}

// 次の動ける人へ進める。動けない人は、足もとの氷を取って抜ける
function passTurn(s) {
    for (let k = 0; k < s.n; k++) {
        s.current = (s.current + 1) % s.n;
        if (s.out[s.current]) continue;
        const free = s.pos.some((c, i) => c >= 0 && s.owner[i] === s.current && RAYS[c].some(ray => s.fish[ray[0]] > 0 && !s.occupied[ray[0]]));
        if (free) return;
        for (let i = 0; i < s.pos.length; i++) if (s.owner[i] === s.current && s.pos[i] >= 0) { take(s, i); s.pos[i] = -1; }
        s.out[s.current] = true;
    }
}

function applyMove(s, m) {
    const i = m >> 6;
    const to = m & 63;
    if (s.placing > 0) {
        s.placing -= 1;
        s.pos[i] = to;
        s.occupied[to] = true;
        if (s.placing > 0) s.current = (s.current + 1) % s.n;
        else {
            s.current = (s.first + s.n - 1) % s.n;
            passTurn(s);
        }
        return;
    }
    take(s, i);
    s.pos[i] = to;
    s.occupied[to] = true;
    passTurn(s);
}

function playToEnd(s, int) {
    while (!finished(s)) {
        const list = listMoves(s);
        if (!list.length) {
            passTurn(s);
            continue;
        }
        let m = list[int(list.length)];
        if (!s.placing) {
            for (let k = 1; k < ROLLOUT_PICK; k++) {
                const other = list[int(list.length)];
                if (s.fish[other & 63] > s.fish[m & 63]) m = other;
            }
        }
        applyMove(s, m);
    }
}

// 終局の点（人ごとに0〜1）。勝ちは魚の数、並んだら氷の枚数
function rewards(s) {
    const rank = s.got.map((fish, i) => fish * 100 + s.tiles[i]);
    const top = Math.max(...rank);
    const winners = rank.filter(r => r === top).length;
    return s.got.map((fish, i) => {
        const other = Math.max(...s.got.filter((_, j) => j !== i));
        const margin = Math.max(0, Math.min(1, 0.5 + (fish - other) / 30));
        return (1 - FISH_SHARE) * (rank[i] === top ? 1 / winners : 0) + FISH_SHARE * margin;
    });
}

function monteCarlo(view, rand) {
    const root = playoutState(view);
    let seed = Math.floor(rand() * 2 ** 32) >>> 0 || 1;
    const int = (n) => { // xorshift（同じ rand なら同じ手になる）
        seed ^= seed << 13;
        seed >>>= 0;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        seed >>>= 0;
        return seed % n;
    };
    const tree = { visits: 0, moves: listMoves(root), kids: [] };
    if (!tree.moves.length) return null;
    const playouts = tree.moves.length === 1 ? 1 : PLAYOUTS[root.n];
    for (let n = 0; n < playouts; n++) {
        const s = copyState(root);
        const path = [];
        let node = tree;
        while (!finished(s)) {
            node.moves ??= listMoves(s);
            if (!node.moves.length) break;
            let child = null;
            const untried = node.moves.length - node.kids.length;
            if (untried > 0) {
                const next = node.kids.length;
                const j = next + int(untried);
                [node.moves[next], node.moves[j]] = [node.moves[j], node.moves[next]];
                child = { move: node.moves[next], mover: s.current, visits: 0, score: 0, moves: null, kids: [] };
                node.kids.push(child);
                path.push(child);
                applyMove(s, child.move);
                break;
            }
            const spread = Math.log(node.visits);
            let best = -Infinity;
            for (const kid of node.kids) {
                const value = kid.score / kid.visits + EXPLORE * Math.sqrt(spread / kid.visits);
                if (value > best) { best = value; child = kid; }
            }
            path.push(child);
            applyMove(s, child.move);
            node = child;
        }
        playToEnd(s, int);
        const result = rewards(s);
        tree.visits += 1;
        for (const step of path) {
            step.visits += 1;
            step.score += result[step.mover];
        }
    }
    const { move } = tree.kids.reduce((a, b) => (b.visits > a.visits ? b : a));
    return view.phase === 'place' ? { type: 'place', cell: move & 63 } : { type: 'move', penguin: move >> 6, to: move & 63 };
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
    const fallback = game.phase === 'place'
        ? { type: 'place', cell: game.placeable()[0] }
        : (() => {
            const i = game.movablePenguins(seat)[0];
            return { type: 'move', penguin: i, to: game.movesOf(i)[0] };
        })();
    return game.applyCommand(seat, fallback) ? fallback : null;
}

// ヒント：人が操作する番に、CPU（ふつう）が選ぶ手を返す。盤は全員に見えているので、隠す情報はない
// 状態は変えず、ゲームの乱数も使わない（CPU 用の別の乱数）ので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCommand(createGameView(game, seat), 'normal', cpuRandom(game, seat));
}
