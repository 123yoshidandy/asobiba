/**
 * ソルバー（論理だけで確かめられるマスを探す）。DOM に触れない
 *
 * 見えている数字だけから、確実に安全なマス・確実に地雷のマスを決める。当てずっぽうはしない
 * 使う手：
 *   basic   1つの数字のまわりで、残りの地雷が 0 なら全部安全、閉じたマスの数と同じなら全部地雷
 *   subset  ある数字の閉じたマスが、別の数字の閉じたマスの一部なら、差の分から決める
 *   enum    つながった数字のまとまりごとに、地雷の置き方を数え上げて、どの置き方でも同じマスを決める
 *   count   地雷の残りが 0 なら、のこりの閉じたマスは全部安全。閉じたマスの数と同じなら全部地雷
 * 打ち切りは時間ではなく、数え上げの手数（maxNodes）で決める。どの端末でも同じ盤が同じ答えになるので、今日の問題がだれにも同じ盤になる
 *
 * 局面の見え方（view）：{ cols, rows, mineCount, state }
 *   state[i]：-1 閉じている（旗や印は見ない）・0 以上 開いていて、となりの地雷の数
 *   liar：state の数字は本当の数の +1 か -1（本当が 0 なら 1）。条件は「どちらかの数」になる
 *   torus：端がつながる盤。hex：六角の盤。multi：1マスに地雷が最大3個（閉じたマスは 0〜3 個のどれか）
 */

import { neighborsOf, makeMines, countNumbers, liarNumbers, mixSeed, LEVELS, MULTI_MAX } from './game.js';

export const ENUM_MAX_NODES = 4000; // 1回の推理で、数え上げに使う手数の上限
const UNKNOWN = -1;

/**
 * 確実に決まるマスを探す。返り値：{ safe: Map(マス → 理由), mines: Map(マス → 理由。value は地雷の数) }
 * 理由：{ rule: 'basic' | 'subset' | 'enum' | 'count', from: 根拠になった数字のマス（なければ -1） }
 * view に合わない（地雷の数が合わない）ときは、そのまま決められる分だけを返す
 */
export function deduce(view, { maxNodes = ENUM_MAX_NODES, enumerate = true } = {}) {
    const { cols, rows, mineCount, state, torus = false, multi = false, hex = false, liar = false } = view;
    const max = multi ? MULTI_MAX : 1; // 1マスの地雷の最大の数
    const n = cols * rows;
    const nb = neighborsOf(cols, rows, torus, hex);
    const known = new Int8Array(n).fill(UNKNOWN); // 決まった地雷の数
    const safe = new Map();
    const mines = new Map();
    let changed = false;

    const decide = (i, value, rule, from) => {
        if (known[i] !== UNKNOWN) return;
        known[i] = value;
        if (value) mines.set(i, { rule, from, value });
        else safe.set(i, { rule, from });
        changed = true;
    };

    // 数字のマスごとの条件：まわりの閉じたマスに、need 個の地雷
    const cons = [];
    const byCell = new Map();
    for (let i = 0; i < n; i++) {
        if (state[i] < 0) continue;
        const cells = nb[i].filter(j => state[j] < 0);
        if (!cells.length) continue;
        const con = { from: i, cells, need: state[i], live: cells, rest: state[i], sums: null };
        cons.push(con);
        for (const j of cells) {
            if (!byCell.has(j)) byCell.set(j, []);
            byCell.get(j).push(con);
        }
    }

    const refresh = (con) => {
        con.live = con.cells.filter(j => known[j] === UNKNOWN);
        const found = con.cells.reduce((sum, j) => sum + Math.max(0, known[j]), 0);
        con.rest = con.need - found;
        // うそつき：残りの地雷は、ありえる数のどれか
        if (liar) con.sums = [con.need - 1 - found, con.need + 1 - found].filter(v => v >= 0 && v <= max * con.live.length);
    };

    // count 個のマスに、合わせて rest 個の地雷：どれも同じ数に決まるなら、その数
    const forcedValue = (rest, count) => (rest === 0 ? 0 : rest === max * count ? max : count === 1 ? rest : null);

    const basicPass = () => {
        for (const con of cons) {
            refresh(con);
            if (!con.live.length) continue;
            const value = !liar ? forcedValue(con.rest, con.live.length) : con.sums.length === 1 ? forcedValue(con.sums[0], con.live.length) : null;
            if (value !== null) for (const j of con.live) decide(j, value, 'basic', con.from);
        }
    };

    const subsetPass = () => {
        for (const a of cons) {
            if (!a.live.length) continue;
            const peers = byCell.get(a.live[0]);
            const inA = new Set(a.live);
            for (const b of peers) {
                if (b === a || b.live.length <= a.live.length) continue;
                const inB = new Set(b.live);
                if (!a.live.every(j => inB.has(j))) continue;
                const diff = b.live.filter(j => !inA.has(j));
                const value = forcedValue(b.rest - a.rest, diff.length);
                if (value !== null) for (const j of diff) decide(j, value, 'subset', a.from);
            }
        }
    };

    let nodes = 0;
    const enumPass = () => {
        // 閉じたマスでつながる条件を、まとまりに分ける
        const live = cons.filter(con => con.live.length);
        const seen = new Set();
        for (const start of live) {
            if (seen.has(start)) continue;
            const group = [];
            const queue = [start];
            seen.add(start);
            while (queue.length) {
                const con = queue.pop();
                group.push(con);
                for (const j of con.live) {
                    for (const other of byCell.get(j)) {
                        if (!seen.has(other) && other.live.length) {
                            seen.add(other);
                            queue.push(other);
                        }
                    }
                }
            }
            enumerateGroup(group);
        }
    };

    const enumerateGroup = (group) => {
        // マスを、条件をたどる順に並べる（早く行き詰まるように）
        const order = [];
        const index = new Map();
        for (const con of group) {
            for (const j of con.live) {
                if (!index.has(j)) {
                    index.set(j, order.length);
                    order.push(j);
                }
            }
        }
        if (order.length > 60) return;
        const conCells = group.map(con => con.live.map(j => index.get(j)));
        // 条件は「置いた数 + a が 0 〜 残りのマスに置ける数」。うそつきは a が2つある（left は置いた数の符号を逆にした値）
        const left = group.map(con => (liar ? 0 : con.rest));
        const sums = group.map(con => (liar ? con.sums : [0]));
        const fits = (k) => sums[k].some(a => left[k] + a >= 0 && left[k] + a <= max * free[k]);
        const free = group.map(con => con.live.length);
        const cellCons = order.map(() => []);
        conCells.forEach((cells, k) => cells.forEach(c => cellCons[c].push(k)));
        const assign = new Array(order.length).fill(0);
        const low = new Array(order.length).fill(max);
        const high = new Array(order.length).fill(0);
        let solutions = 0;
        let aborted = false;

        const walk = (pos) => {
            if (aborted) return;
            if (++nodes > maxNodes) {
                aborted = true;
                return;
            }
            if (pos === order.length) {
                solutions++;
                for (let c = 0; c < order.length; c++) {
                    if (assign[c] < low[c]) low[c] = assign[c];
                    if (assign[c] > high[c]) high[c] = assign[c];
                }
                return;
            }
            for (let value = 0; value <= max; value++) {
                let ok = true;
                for (const k of cellCons[pos]) {
                    left[k] -= value;
                    free[k]--;
                    if (!fits(k)) ok = false;
                }
                if (ok) {
                    assign[pos] = value;
                    walk(pos + 1);
                }
                for (const k of cellCons[pos]) {
                    left[k] += value;
                    free[k]++;
                }
                if (aborted) return;
            }
        };
        walk(0);
        if (aborted || !solutions) return;
        order.forEach((cell, c) => {
            if (low[c] === high[c]) decide(cell, low[c], 'enum', -1);
        });
    };

    const countPass = () => {
        let unknown = 0;
        let found = 0;
        for (let i = 0; i < n; i++) {
            if (state[i] >= 0) continue;
            if (known[i] === UNKNOWN) unknown++;
            else found += known[i];
        }
        const rest = mineCount - found;
        if (!unknown) return;
        const value = forcedValue(rest, unknown);
        if (value === null) return;
        for (let i = 0; i < n; i++) if (state[i] < 0 && known[i] === UNKNOWN) decide(i, value, 'count', -1);
    };

    do {
        changed = false;
        basicPass();
        if (!changed && !liar) subsetPass();
        if (!changed && enumerate) enumPass();
        if (!changed) countPass();
    } while (changed);
    return { safe, mines };
}

// 見えている局面（game.js の局面）を、ソルバーの見え方にする
export function viewOf(game) {
    return {
        cols: game.cols,
        rows: game.rows,
        mineCount: game.mineCount,
        torus: game.torus,
        multi: game.multi,
        hex: game.hex,
        liar: game.liar,
        state: game.opened.map((open, i) => (open ? game.numbers[i] : -1))
    };
}

/**
 * 最初に start を開いた盤を、論理だけで最後まで解けるか
 * mines：地雷の置き方（マスごとの地雷の数）。返り値：{ solved, opened }
 */
export function solvesFrom(level, mines, start, { layout = 0, maxNodes = ENUM_MAX_NODES, torus = false, multi = false, hex = false, liar = false } = {}) {
    const { cols, rows } = LEVELS[level];
    const mineCount = mines.reduce((sum, m) => sum + m, 0);
    const nb = neighborsOf(cols, rows, torus, hex);
    const truth = countNumbers(cols, rows, mines, torus, hex);
    const numbers = liar ? liarNumbers(truth, layout) : truth;
    const state = new Array(cols * rows).fill(-1);
    let opened = 0;
    const total = mines.filter(m => !m).length;
    const open = (from) => {
        const stack = [from];
        while (stack.length) {
            const i = stack.pop();
            if (state[i] >= 0 || mines[i]) continue;
            state[i] = numbers[i];
            opened++;
            if (truth[i] === 0) for (const j of nb[i]) if (state[j] < 0) stack.push(j);
        }
    };
    open(start);
    const view = { cols, rows, mineCount, state, torus, multi, hex, liar };
    while (opened < total) {
        const { safe } = deduce(view, { maxNodes });
        if (!safe.size) break;
        for (const i of safe.keys()) open(i);
    }
    return { solved: opened === total, opened };
}

/**
 * 運に頼らず解ける盤の候補を、順に作る（候補 k の地雷の置き方のシードは、k = 0 が base、k ≥ 1 が mixSeed(base, k)）
 * 1つ作るたびに { index, layout, solved } を返す。呼ぶ側が、解けた候補で止める・何個目で諦めるかを決める
 */
export function* layoutCandidates(base, level, start, { maxNodes = ENUM_MAX_NODES, torus = false, multi = false, hex = false, liar = false } = {}) {
    for (let index = 0; ; index++) {
        const layout = index === 0 ? base >>> 0 : mixSeed(base, index);
        const mines = makeMines(level, layout, start, { torus, multi, hex, liar });
        yield { index, layout, solved: solvesFrom(level, mines, start, { layout, maxNodes, torus, multi, hex, liar }).solved };
    }
}

// 候補を打ち切りの数まで調べ、最初に解けたものを返す。なければ最初の候補（solved: false）
export function pickLayout(base, level, start, { limit = 200, maxNodes = ENUM_MAX_NODES, torus = false, multi = false, hex = false, liar = false } = {}) {
    let first = null;
    for (const candidate of layoutCandidates(base, level, start, { maxNodes, torus, multi, hex, liar })) {
        first ??= candidate;
        if (candidate.solved) return candidate;
        if (candidate.index + 1 >= limit) return { ...first, solved: false };
    }
    return first;
}
