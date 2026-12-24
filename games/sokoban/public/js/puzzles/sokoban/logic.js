/**
 * 倉庫番のロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 問題：{ stage, total, rows }
 *   rows   盤の行（文字列の配列）。# 壁 / 空白 床 / . 置き場 / $ 荷物 / * 置き場の上の荷物 / @ 自分 / + 置き場の上の自分
 *   stage  その難しさの何面目か（1 から）。total はその難しさの面数
 * 状態：{ moves: 'udlr…' }（自分が動いた向きの列。u 上・d 下・l 左・r 右。荷物の位置は問題に順に当てて求める＝状態と盤が食い違わない）
 * 入力：{ dir: 'u'|'d'|'l'|'r' }（その向きに1マス動く。荷物があれば押す）か、{ back: true }（直前の1手を取り消す）
 *
 * 手：となりが壁なら動けない。となりが荷物なら、その先が床か置き場（壁・荷物でない）のときだけ押して動く。荷物は引けない
 * 勝ち：すべての荷物が置き場の上にある。解は何通りもあるので、solve の count は「解けるか」（1 か 0）
 * 解く：荷物の位置と「自分が行き来できる範囲」を1つの局面として、押す回数の少ない順に探す（幅優先）
 *       荷物を押しても置き場へ行けないマス（行き止まり）や、動かせない固まりになる押しは、探さない
 */

export const DIRS = { u: [-1, 0], d: [1, 0], l: [0, -1], r: [0, 1] };
export const DIR_KEYS = ['u', 'd', 'l', 'r'];
const MAX_SIZE = 16;
const MAX_MOVES = 5000;
const NODE_LIMIT = 600000;
const HINT_NODE_LIMIT = 60000;
const PULL_HINT_NODE_LIMIT = 200000; // 引くだけは1手ずつの局面なので、多めに

// ---------- 盤 ----------

// 問題の形が正しいか（壊れた問題でも投げないように、使う前に確かめる）
export function validPuzzle(puzzle) {
    const rows = puzzle?.rows;
    if (!Array.isArray(rows) || rows.length < 3 || rows.length > MAX_SIZE) return false;
    if (!rows.every(row => typeof row === 'string' && row.length >= 3 && row.length <= MAX_SIZE && /^[# .$*@+]+$/.test(row))) return false;
    let players = 0;
    let boxes = 0;
    let goals = 0;
    for (const row of rows) {
        for (const ch of row) {
            if (ch === '@' || ch === '+') players++;
            if (ch === '$' || ch === '*') boxes++;
            if (ch === '.' || ch === '*' || ch === '+') goals++;
        }
    }
    return players === 1 && boxes >= 1 && boxes === goals;
}

const compiled = new WeakMap();
// 盤の情報：幅・高さ・壁・置き場・はじめの荷物と自分の位置（マスの番号は 行 * 幅 + 列）。外側は壁として扱う
export function boardInfo(puzzle) {
    const cached = compiled.get(puzzle);
    if (cached) return cached;
    const height = puzzle.rows.length;
    const width = Math.max(...puzzle.rows.map(row => row.length));
    const wall = new Uint8Array(width * height).fill(1);
    const goal = new Uint8Array(width * height);
    const boxes = [];
    let player = -1;
    puzzle.rows.forEach((row, r) => {
        for (let c = 0; c < row.length; c++) {
            const ch = row[c];
            const cell = r * width + c;
            if (ch === '#') continue;
            wall[cell] = 0;
            if (ch === '.' || ch === '*' || ch === '+') goal[cell] = 1;
            if (ch === '$' || ch === '*') boxes.push(cell);
            if (ch === '@' || ch === '+') player = cell;
        }
    });
    // 隣のマス（外・壁なら -1）
    const next = {};
    for (const key of DIR_KEYS) {
        const [dr, dc] = DIRS[key];
        next[key] = new Int32Array(width * height).fill(-1);
        for (let cell = 0; cell < width * height; cell++) {
            const r = Math.floor(cell / width) + dr;
            const c = (cell % width) + dc;
            if (r >= 0 && c >= 0 && r < height && c < width && !wall[r * width + c]) next[key][cell] = r * width + c;
        }
    }
    const info = { width, height, wall, goal, boxes, player, next, dist: null, dead: null, pull: Boolean(puzzle.pull) };
    info.dist = info.pull ? pullDistances(info) : pushDistances(info);
    info.dead = info.dist.map(d => (d < 0 ? 1 : 0));
    compiled.set(puzzle, info);
    return info;
}

// 荷物を1つだけ置いたときの、置き場までの押す回数（他の荷物と自分の位置は考えない）。着けないマスは -1（行き止まり）
// 置き場から、荷物を逆向きに「引いて」いけるマスだけが、着けるマス
function pushDistances(info) {
    const { width, height, wall, goal, next } = info;
    const dist = new Int16Array(width * height).fill(-1);
    const queue = [];
    for (let cell = 0; cell < width * height; cell++) if (goal[cell] && !wall[cell]) { dist[cell] = 0; queue.push(cell); }
    for (let head = 0; head < queue.length; head++) {
        const cell = queue[head];
        for (const key of DIR_KEYS) {
            // cell に荷物があり、from から cell へ押してきた：from = cell の反対側、押す人は from のさらに反対側にいる
            const back = OPPOSITE[key];
            const from = next[back][cell];
            const stand = from >= 0 ? next[back][from] : -1;
            if (from >= 0 && stand >= 0 && dist[from] < 0) { dist[from] = dist[cell] + 1; queue.push(from); }
        }
    }
    return dist;
}

export const OPPOSITE = { u: 'd', d: 'u', l: 'r', r: 'l' };

// 引くだけの面で、荷物を1つだけ置いたときの、置き場までの引く回数。着けないマスは -1
// 置き場から逆にたどる：cell へ引いて来た荷物は from にあり、そのとき自分は cell にいて、もう1マス先へ下がった
function pullDistances(info) {
    const { width, height, wall, goal, next } = info;
    const dist = new Int16Array(width * height).fill(-1);
    const queue = [];
    for (let cell = 0; cell < width * height; cell++) if (goal[cell] && !wall[cell]) { dist[cell] = 0; queue.push(cell); }
    for (let head = 0; head < queue.length; head++) {
        const cell = queue[head];
        for (const key of DIR_KEYS) {
            const from = next[OPPOSITE[key]][cell];
            if (from >= 0 && next[key][cell] >= 0 && dist[from] < 0) { dist[from] = dist[cell] + 1; queue.push(from); }
        }
    }
    return dist;
}

// ---------- 動き ----------

// 1手動く。動けなければ null。荷物の配列（boxes）は書き換えず、押したときだけ新しい配列を返す
// 引くだけの面（info.pull）では、荷物へは進めず、背中の側の荷物が必ずついて来る（pushed は「荷物が動いた」）
export function step(info, boxes, player, key) {
    const to = info.next[key][player];
    if (to < 0) return null;
    const at = boxes.indexOf(to);
    if (info.pull) {
        if (at >= 0) return null;
        const behind = boxes.indexOf(info.next[OPPOSITE[key]][player]);
        if (behind < 0) return { player: to, boxes, pushed: false };
        const dragged = boxes.slice();
        dragged[behind] = player;
        return { player: to, boxes: dragged, pushed: true };
    }
    if (at < 0) return { player: to, boxes, pushed: false };
    const beyond = info.next[key][to];
    if (beyond < 0 || boxes.includes(beyond)) return null;
    const moved = boxes.slice();
    moved[at] = beyond;
    return { player: to, boxes: moved, pushed: true };
}

const validMoves = (state) => typeof state?.moves === 'string' && state.moves.length <= MAX_MOVES && /^[udlr]*$/.test(state.moves);

// 状態を当てた今の盤：{ player, boxes, steps, pushes }（問題・状態がおかしい、動けない手があれば null）
export function playedState(puzzle, state) {
    if (!validPuzzle(puzzle) || !validMoves(state)) return null;
    const info = boardInfo(puzzle);
    let boxes = info.boxes;
    let player = info.player;
    let pushes = 0;
    for (const key of state.moves) {
        const result = step(info, boxes, player, key);
        if (!result) return null;
        ({ player, boxes } = result);
        if (result.pushed) pushes++;
    }
    return { player, boxes, steps: state.moves.length, pushes };
}

export const boxesDone = (info, boxes) => boxes.every(cell => info.goal[cell]);
export const countOnGoal = (info, boxes) => boxes.filter(cell => info.goal[cell]).length;

// ---------- 解く ----------

// 荷物を避けて、自分が行ける範囲（行けるマスごとの、そこへ着く最後の手とひとつ前のマス）
function reach(info, boxes, player) {
    const { width, height, next } = info;
    const blocked = new Uint8Array(width * height);
    for (const cell of boxes) blocked[cell] = 1;
    const from = new Int32Array(width * height).fill(-2);
    const how = new Array(width * height);
    const order = [player];
    from[player] = -1;
    for (let head = 0; head < order.length; head++) {
        const cell = order[head];
        for (const key of DIR_KEYS) {
            const to = next[key][cell];
            if (to < 0 || blocked[to] || from[to] !== -2) continue;
            from[to] = cell;
            how[to] = key;
            order.push(to);
        }
    }
    return { from, how, order };
}

// from から to までの歩き方（'udlr' の文字列）。行けなければ null
function walkPath(reached, player, to) {
    if (reached.from[to] === -2) return null;
    let path = '';
    for (let cell = to; cell !== player; cell = reached.from[cell]) path = reached.how[cell] + path;
    return path;
}

// 動かした荷物（at）が、動かせない固まりに入ったか（2×2 のマスがすべて壁か荷物で、置き場にない荷物を含む）
function frozen(info, boxes, at) {
    const { width, wall, goal } = info;
    const blocked = (cell) => cell < 0 || wall[cell] === 1 || boxes.includes(cell);
    const r = Math.floor(at / width);
    const c = at % width;
    for (const dr of [-1, 1]) {
        for (const dc of [-1, 1]) {
            const cells = [at, (r + dr) * width + c, r * width + c + dc, (r + dr) * width + c + dc];
            const inside = (r + dr >= 0) && (c + dc >= 0) && (c + dc < width);
            if (!inside) continue;
            if (cells.every(blocked) && cells.some(cell => boxes.includes(cell) && !goal[cell])) return true;
        }
    }
    return false;
}

// 小さい順に取り出せる山（優先度が同じなら、入れた順）
class Heap {
    constructor() { this.items = []; this.seq = 0; }
    get size() { return this.items.length; }
    push(priority, value) {
        const items = this.items;
        items.push({ priority, seq: this.seq++, value });
        let i = items.length - 1;
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (!less(items[i], items[parent])) break;
            [items[i], items[parent]] = [items[parent], items[i]];
            i = parent;
        }
    }
    pop() {
        const items = this.items;
        const top = items[0];
        const last = items.pop();
        if (items.length) {
            items[0] = last;
            let i = 0;
            for (;;) {
                const l = 2 * i + 1;
                const r = l + 1;
                let m = i;
                if (l < items.length && less(items[l], items[m])) m = l;
                if (r < items.length && less(items[r], items[m])) m = r;
                if (m === i) break;
                [items[i], items[m]] = [items[m], items[i]];
                i = m;
            }
        }
        return top.value;
    }
}
const less = (a, b) => a.priority < b.priority || (a.priority === b.priority && a.seq < b.seq);

/**
 * 今の盤から全部の荷物を置き場に運ぶ手順を探す
 * 局面（荷物の位置と、自分が行き来できる範囲）を、押す回数が少ない順に調べる（weight が 0 なら、押す回数が最少の手順）
 * weight を上げると、置き場に近い局面から先に調べて速くなる（手順は最少でなくなる。ヒント用）
 * 戻り値：{ status: 'solved', moves: 'udlr…', pushes: 押す回数, nodes: 調べた局面の数 } か { status: 'dead' }（運べない）か { status: 'unknown' }（探しきれなかった）
 */
export function solveFrom(puzzle, boxes, player, { nodeLimit = NODE_LIMIT, weight = 0 } = {}) {
    const info = boardInfo(puzzle);
    if (boxesDone(info, boxes)) return { status: 'solved', moves: '', pushes: 0, nodes: 1 };
    if (info.pull) return solvePull(info, boxes, player, { nodeLimit, weight });
    // 荷物がすでに行き止まりのマスにあれば、置き場の上でない限り運べない
    if (boxes.some(cell => info.dead[cell] && !info.goal[cell])) return { status: 'dead' };
    const estimate = (list) => list.reduce((sum, cell) => sum + Math.max(0, info.dist[cell]), 0);
    const startBoxes = boxes.slice().sort((a, b) => a - b);
    const keyOf = (list, region) => `${list.join(',')}|${region}`;
    const first = reach(info, startBoxes, player);
    // 局面の記録：key → 1つ前の局面と、そこからの押し方（stand に立って dir に押した）
    const seen = new Map();
    const startKey = keyOf(startBoxes, Math.min(...first.order));
    seen.set(startKey, { parent: null });
    const open = new Heap();
    open.push(weight * estimate(startBoxes), { boxes: startBoxes, player, key: startKey, reached: first, depth: 0 });
    let count = 1;
    while (open.size) {
        const node = open.pop();
        const { reached } = node;
        for (const cell of node.boxes) {
            for (const dir of DIR_KEYS) {
                // 荷物 cell を dir に押す：自分は反対側（stand）にいて、押す先（to）が空いている
                const stand = info.next[OPPOSITE[dir]][cell];
                const to = info.next[dir][cell];
                if (stand < 0 || to < 0 || reached.from[stand] === -2) continue;
                if (node.boxes.includes(to) || (info.dead[to] && !info.goal[to])) continue;
                const moved = node.boxes.map(b => (b === cell ? to : b)).sort((a, b) => a - b);
                const after = reach(info, moved, cell);
                const key = keyOf(moved, Math.min(...after.order));
                if (seen.has(key)) continue;
                if (frozen(info, moved, to)) continue;
                seen.set(key, { parent: node.key, stand, dir, boxes: node.boxes, player: node.player });
                if (boxesDone(info, moved)) return { status: 'solved', nodes: count, ...expand(info, seen, key, startKey) };
                if (++count > nodeLimit) return { status: 'unknown' };
                open.push(node.depth + 1 + weight * estimate(moved), { boxes: moved, player: cell, key, reached: after, depth: node.depth + 1 });
            }
        }
    }
    return { status: 'dead' };
}

// 引くだけの面：荷物が勝手について来るので、歩きをまとめられない。1手ずつ、手数の少ない順（weight が 0 より大きいと置き場に近い順）に調べる
function solvePull(info, boxes, player, { nodeLimit, weight }) {
    if (boxes.some(cell => info.dead[cell])) return { status: 'dead' };
    const estimate = (list) => list.reduce((sum, cell) => sum + info.dist[cell], 0);
    const keyOf = (list, at) => `${at}|${list.slice().sort((a, b) => a - b).join(',')}`;
    const seen = new Set([keyOf(boxes, player)]);
    const open = new Heap();
    open.push(0, { boxes, player, moves: '', pulls: 0 });
    let count = 1;
    while (open.size) {
        const node = open.pop();
        for (const dir of DIR_KEYS) {
            const result = step(info, node.boxes, node.player, dir);
            if (!result || (result.pushed && result.boxes.some(cell => info.dead[cell]))) continue;
            const key = keyOf(result.boxes, result.player);
            if (seen.has(key)) continue;
            seen.add(key);
            const next = { boxes: result.boxes, player: result.player, moves: node.moves + dir, pulls: node.pulls + (result.pushed ? 1 : 0) };
            if (boxesDone(info, next.boxes)) return { status: 'solved', moves: next.moves, pushes: next.pulls, nodes: count };
            if (++count > nodeLimit) return { status: 'unknown' };
            open.push(next.moves.length + (weight || 1) * estimate(next.boxes), next);
        }
    }
    return { status: 'dead' };
}

// 局面の記録をたどって、歩きと押しをつないだ手の列にする
function expand(info, seen, goalKey, startKey) {
    const chain = [];
    for (let key = goalKey; key !== startKey; key = seen.get(key).parent) chain.push(seen.get(key));
    chain.reverse();
    let moves = '';
    for (const link of chain) {
        const reached = reach(info, link.boxes, link.player);
        moves += walkPath(reached, link.player, link.stand) + link.dir;
    }
    return { moves, pushes: chain.length };
}

// ヒントなどで同じ盤を何度も解かないよう、直近の答えを覚えておく（ヒントは、最少でなくてよいので、速い探し方）
const memo = new Map();
export function solveState(puzzle, now) {
    const keyOf = (boxes, player) => `${puzzle.pull ? 'pull' : ''}${JSON.stringify(puzzle.rows)}|${boxes.join(',')}|${player}`;
    const key = keyOf(now.boxes, now.player);
    if (memo.has(key)) return memo.get(key);
    const result = solveFrom(puzzle, now.boxes, now.player, { weight: 3, nodeLimit: puzzle.pull ? PULL_HINT_NODE_LIMIT : HINT_NODE_LIMIT });
    if (memo.size > 200) memo.clear();
    memo.set(key, result);
    // 引くだけの面は、途中の盤ごとに残りの手順を覚える（解き直すたびに道が変わって、行ったり来たりしないように）
    if (puzzle.pull && result.status === 'solved') {
        const info = boardInfo(puzzle);
        let at = now;
        let left = result.pushes;
        for (let i = 0; i < result.moves.length - 1; i++) {
            at = step(info, at.boxes, at.player, result.moves[i]);
            if (at.pushed) left--;
            memo.set(keyOf(at.boxes, at.player), { status: 'solved', moves: result.moves.slice(i + 1), pushes: left });
        }
    }
    return result;
}

// 行き詰まった盤で、何手戻せば運べるか（分からなければ 0）
// 運べるかが変わるのは押したところだけなので、後ろの「押す前の盤」から順に調べる。調べる数と局面の数には上限を付ける
const UNDO_TRIES = 20;
const UNDO_NODE_LIMIT = 20000;
const undoMemo = new Map();
export function undoCountToSolvable(puzzle, state) {
    if (!playedState(puzzle, state)) return 0;
    const key = `${JSON.stringify(puzzle.rows)}|${state.moves}`;
    if (undoMemo.has(key)) return undoMemo.get(key);
    const info = boardInfo(puzzle);
    const before = []; // 押す前の盤：{ length（そこまでの手数）, boxes, player }
    let boxes = info.boxes;
    let player = info.player;
    [...state.moves].forEach((dir, length) => {
        const moved = step(info, boxes, player, dir);
        if (moved.pushed) before.push({ length, boxes, player });
        ({ boxes, player } = moved);
    });
    let count = 0;
    for (const at of before.reverse().slice(0, UNDO_TRIES)) {
        if (solveFrom(puzzle, at.boxes, at.player, { weight: 3, nodeLimit: UNDO_NODE_LIMIT }).status !== 'solved') continue;
        count = state.moves.length - at.length;
        break;
    }
    if (undoMemo.size > 200) undoMemo.clear();
    undoMemo.set(key, count);
    return count;
}

// ---------- 盤の作り（テスト・遊び方の図）----------

// 行の文字列から問題を作る
export const puzzleOf = (rows, stage = 1, total = 1) => ({ stage, total, rows });

// 状態を当てた盤を、行の文字列にする（確かめ・表示用）
export function boardRows(puzzle, state = { moves: '' }) {
    const now = playedState(puzzle, state);
    if (!now) return null;
    const info = boardInfo(puzzle);
    return puzzle.rows.map((_row, r) => Array.from({ length: info.width }, (_, c) => {
        const cell = r * info.width + c;
        if (info.wall[cell]) return '#';
        const box = now.boxes.includes(cell);
        const me = now.player === cell;
        if (box) return info.goal[cell] ? '*' : '$';
        if (me) return info.goal[cell] ? '+' : '@';
        return info.goal[cell] ? '.' : ' ';
    }).join(''));
}
