/**
 * 地雷取りの CPU（見えている数字と、取られた地雷だけを使う）
 * - やさしい：ほぼでたらめ。数字1つで分かる地雷は、ときどき取る
 * - ふつう：数字1つで分かる地雷を取る。なければ、数字の割合が高いマス
 * - つよい：数字の組み合わせを数え上げて、地雷の見込みがいちばん高いマス
 * 読みの打ち切りは、時間ではなく数え上げの手数
 */

import { neighborsOf } from './game.js';
import { createRandom } from './random.js';
import { CLOSED, CLAIMED, duelView } from './duel.js';

export const DUEL_LEVELS = ['easy', 'normal', 'strong'];
export const DUEL_LEVEL_NAMES = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const normalizeDuelLevel = (level) => (DUEL_LEVELS.includes(level) ? level : 'normal');

const MAX_NODES = 20000;
const MAX_GROUP = 48;

// 数字ごとの条件（閉じたマス cells に、地雷が need 個）
function constraintsOf(view) {
    const nb = neighborsOf(view.cols, view.rows);
    const list = [];
    view.cells.forEach((n, i) => {
        if (n < 0) return;
        const cells = nb[i].filter(j => view.cells[j] === CLOSED);
        if (cells.length) list.push({ cells, need: n - nb[i].filter(j => view.cells[j] === CLAIMED).length });
    });
    return list;
}

// 数字1つずつで決まるマス（値は 0 か 1）。deep なら、決まったマスを除いてくり返す
function sureCells(cons, deep) {
    const known = new Map();
    let changed = true;
    while (changed) {
        changed = false;
        for (const con of cons) {
            const live = deep ? con.cells.filter(j => !known.has(j)) : con.cells;
            const need = deep ? con.need - con.cells.reduce((sum, j) => sum + (known.get(j) ?? 0), 0) : con.need;
            const value = need === 0 ? 0 : need === live.length ? 1 : null;
            if (value === null) continue;
            for (const j of live) {
                if (known.has(j)) continue;
                known.set(j, value);
                changed = deep;
            }
        }
    }
    return known;
}

// つながった条件のまとまりごとに数え上げて、マスごとの地雷の見込みを出す
function probabilities(view, cons) {
    const known = sureCells(cons, true);
    const prob = new Map(known);
    const live = cons
        .map(con => ({ cells: con.cells.filter(j => !known.has(j)), need: con.need - con.cells.reduce((sum, j) => sum + (known.get(j) ?? 0), 0) }))
        .filter(con => con.cells.length);
    const byCell = new Map();
    for (const con of live) for (const j of con.cells) (byCell.get(j) ?? byCell.set(j, []).get(j)).push(con);
    const seen = new Set();
    for (const start of live) {
        if (seen.has(start)) continue;
        seen.add(start);
        const queue = [start];
        const order = [];
        const inOrder = new Set();
        const group = [];
        while (queue.length) {
            const con = queue.shift();
            group.push(con);
            for (const j of con.cells) {
                if (!inOrder.has(j)) {
                    inOrder.add(j);
                    order.push(j);
                }
                for (const other of byCell.get(j)) {
                    if (!seen.has(other)) {
                        seen.add(other);
                        queue.push(other);
                    }
                }
            }
        }
        const counts = order.length <= MAX_GROUP ? enumerate(order, group, byCell) : null;
        order.forEach((cell, k) => {
            // 数え切れないときは、数字ごとの割合の大きいほう
            prob.set(cell, counts ? counts.mines[k] / counts.total : Math.max(...byCell.get(cell).map(con => con.need / con.cells.length)));
        });
    }
    return prob;
}

function enumerate(order, group, byCell) {
    const left = new Map(group.map(con => [con, con.need]));
    const free = new Map(group.map(con => [con, con.cells.length]));
    const assign = new Array(order.length).fill(0);
    const mines = new Array(order.length).fill(0);
    let total = 0;
    let nodes = 0;
    const walk = (pos) => {
        if (++nodes > MAX_NODES) return;
        if (pos === order.length) {
            total++;
            assign.forEach((value, k) => { mines[k] += value; });
            return;
        }
        const cons = byCell.get(order[pos]);
        for (const value of [0, 1]) {
            let ok = true;
            for (const con of cons) {
                left.set(con, left.get(con) - value);
                free.set(con, free.get(con) - 1);
                if (left.get(con) < 0 || left.get(con) > free.get(con)) ok = false;
            }
            if (ok) {
                assign[pos] = value;
                walk(pos + 1);
            }
            for (const con of cons) {
                left.set(con, left.get(con) + value);
                free.set(con, free.get(con) + 1);
            }
        }
    };
    walk(0);
    return nodes <= MAX_NODES && total ? { mines, total } : null;
}

const pick = (list, random) => list[Math.floor(random() * list.length)];

// いちばん点の高いマス（同じなら、でたらめ）
function best(cells, score, random) {
    let top = -Infinity;
    let out = [];
    for (const i of cells) {
        const value = score(i);
        if (value > top + 1e-9) [top, out] = [value, [i]];
        else if (value > top - 1e-9) out.push(i);
    }
    return pick(out, random);
}

// 開けるマスを選ぶ。返り値：{ cell, chance（地雷の見込み 0〜1） }
export function chooseCell(view, level, random) {
    const closed = view.cells.map((n, i) => (n === CLOSED ? i : -1)).filter(i => i >= 0);
    const left = view.mineCount - view.cells.filter(n => n === CLAIMED).length;
    const density = left / closed.length;
    const cons = constraintsOf(view);

    if (level === 'easy') {
        const sure = [...sureCells(cons, false)].filter(([, v]) => v === 1).map(([i]) => i);
        if (sure.length && random() < 0.35) return { cell: pick(sure, random), chance: 1 };
        return { cell: pick(closed, random), chance: density };
    }
    if (level === 'normal') {
        const known = sureCells(cons, false);
        const sure = closed.filter(i => known.get(i) === 1);
        if (sure.length) return { cell: pick(sure, random), chance: 1 };
        const ratio = new Map();
        for (const con of cons) for (const i of con.cells) ratio.set(i, Math.max(ratio.get(i) ?? 0, con.need / con.cells.length));
        const chanceOf = (i) => (known.get(i) === 0 ? 0 : ratio.get(i) ?? density);
        const cell = best(closed, chanceOf, random);
        return { cell, chance: chanceOf(cell) };
    }
    const prob = probabilities(view, cons);
    // 数字に触れていないマスの見込みは、残りの地雷を残りのマスで割る
    const expected = [...prob].reduce((sum, [, p]) => sum + p, 0);
    const outside = closed.length - prob.size;
    const other = outside > 0 ? Math.min(1, Math.max(0, (left - expected) / outside)) : density;
    const nb = neighborsOf(view.cols, view.rows);
    const chanceOf = (i) => prob.get(i) ?? other;
    const cell = best(closed, (i) => {
        const p = chanceOf(i);
        if (p >= 1) return 2;
        // 数字が 0 で広く開くと、相手に手がかりを渡すので、少し避ける
        const spreads = nb[i].every(j => view.cells[j] === CLOSED) ? (1 - p) * (1 - density) ** nb[i].length : 0;
        return p - spreads * 0.3;
    }, random);
    return { cell, chance: chanceOf(cell) };
}

// 同じ局面なら同じ手（シードと手数から乱数を作る。記録の再現はずれない）
export function cpuCell(duel, level) {
    const random = createRandom((Math.imul(duel.seed ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(duel.commands.length + 1, 0x27D4EB2F)) >>> 0);
    return chooseCell(duelView(duel), normalizeDuelLevel(level), random);
}
