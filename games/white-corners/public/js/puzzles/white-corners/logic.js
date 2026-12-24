/**
 * 三角と白い四角のロジック（DOM に触れない。サーバーとテストも読む）
 *
 * 問題  { width, height, cells }   cells はマスごとに -2 白いマス・-1 黒いマス・0〜4 数字つきの黒いマス
 * 状態  { values }  白いマスごとに 0 まだ・1〜4 三角（黒い直角の角が 左上・右上・右下・左下）・5 白と決めた印
 * 入力  { type: 'set', cell, value }
 *
 * 決まり：残った白い部分はすべて長方形（ななめも含む）。数字は、縦横に隣り合う三角の数
 * 長方形かどうかは、格子の点ごとに見る：点のまわりを 45 度ずつ8つに分け、白の続きが 90度・180度・360度 だけなら長方形になる
 * 解く手（level）：1＝点のまわりの形と数字、2＝仮に置いて矛盾を見る
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

export const SPECS = {
    easy: { width: 5, height: 5, level: 1, black: 0.26, hide: 0.2 },
    normal: { width: 7, height: 7, level: 1, black: 0.26, hide: 1 },
    hard: { width: 8, height: 8, level: 2, black: 0.25, hide: 1 }
};
export const WHITE = -2;
export const BLACK = -1;
export const DOT = 5;
export const CORNERS = ['', '左上', '右上', '右下', '左下'];
// 値の候補のビット：0 が白、1〜4 が三角
const ALL = 31;
const TRI = 30;

// 8つの扇は、点の東から時計回り。扇の番号は 点の右下のマス 0,1／左下 2,3／左上 4,5／右上 6,7
// 1つのマスを四分した N・E・S・W のうち、三角で黒くなるもの
const BLACK_QUARTERS = ['', 'NW', 'NE', 'SE', 'SW'];
const QUADRANTS = [
    { dx: 0, dy: 0, sectors: [[0, 'N'], [1, 'W']] },
    { dx: -1, dy: 0, sectors: [[2, 'E'], [3, 'N']] },
    { dx: -1, dy: -1, sectors: [[4, 'S'], [5, 'E']] },
    { dx: 0, dy: -1, sectors: [[6, 'W'], [7, 'S']] }
];
// マスの値ごとに、その点のまわりで白くする扇
const WHITE_BITS = QUADRANTS.map(q => [0, 1, 2, 3, 4].map(v => q.sectors.reduce((bits, [s, side]) => bits | (BLACK_QUARTERS[v].includes(side) && v ? 0 : 1 << s), 0)));

const VALID = Array.from({ length: 256 }, (_, ring) => {
    if (ring === 0 || ring === 255) return true;
    let start = 0;
    while (ring >> start & 1) start++;
    let run = 0;
    for (let i = 1; i <= 8; i++) {
        if (ring >> ((start + i) % 8) & 1) run++;
        else {
            if (run && run !== 2 && run !== 4) return false;
            run = 0;
        }
    }
    return true;
});

const cache = new Map();
export function layout(puzzle) {
    const key = `${puzzle.width}:${puzzle.cells.join(',')}`;
    if (!cache.has(key)) {
        const { width: w, height: h, cells } = puzzle;
        const at = (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? y * w + x : -1);
        const near = cells.map((_, c) => [at(c % w - 1, Math.floor(c / w)), at(c % w + 1, Math.floor(c / w)), at(c % w, Math.floor(c / w) - 1), at(c % w, Math.floor(c / w) + 1)].filter(d => d >= 0 && cells[d] === WHITE));
        const points = [];
        for (let y = 0; y <= h; y++) {
            for (let x = 0; x <= w; x++) {
                const around = QUADRANTS.map((q, i) => ({ quad: i, cell: at(x + q.dx, y + q.dy) })).filter(a => a.cell >= 0 && cells[a.cell] === WHITE);
                if (around.length) points.push(around);
            }
        }
        const clues = cells.map((n, c) => ({ cell: c, n, near: near[c] })).filter(k => k.n >= 0);
        if (cache.size > 40) cache.clear();
        cache.set(key, { points, clues, white: cells.map((n, c) => (n === WHITE ? c : -1)).filter(c => c >= 0) });
    }
    return cache.get(key);
}

// 点のまわりの候補の組み合わせを全部調べて、形が成り立つ値だけを残した候補を返す
function supported(around, dom) {
    const keep = around.map(() => 0);
    const pick = (i, ring, chosen) => {
        if (i === around.length) {
            if (VALID[ring]) for (let k = 0; k < i; k++) keep[k] |= 1 << chosen[k];
            return;
        }
        const { quad, cell } = around[i];
        for (let v = 0; v <= 4; v++) {
            if (!(dom[cell] >> v & 1)) continue;
            chosen[i] = v;
            pick(i + 1, ring | WHITE_BITS[quad][v], chosen);
        }
    };
    pick(0, 0, []);
    return keep;
}

class Board {
    constructor(puzzle, stop) {
        this.puzzle = puzzle;
        this.map = layout(puzzle);
        this.dom = puzzle.cells.map(n => (n === WHITE ? ALL : 1));
        this.stop = stop;
        this.found = null;
        this.bad = false;
        this.changed = false;
    }

    set(cell, mask, why, related = []) {
        const next = this.dom[cell] & mask;
        if (next === this.dom[cell]) return;
        this.dom[cell] = next;
        this.changed = true;
        if (!next) this.bad = true;
        else if (!this.found && this.stop?.(cell, next)) this.found = { cell, mask: next, why, related };
    }

    done() { return this.bad || this.found; }

    basic() {
        const { dom, map } = this;
        for (const clue of map.clues) {
            if (this.done()) return;
            const sure = clue.near.filter(c => !(dom[c] & 1));
            const can = clue.near.filter(c => dom[c] & TRI);
            if (sure.length > clue.n || can.length < clue.n) { this.bad = true; return; }
            if (sure.length === clue.n) {
                for (const c of can) if (dom[c] & 1) this.set(c, 1, `となりの数字 ${clue.n} の三角はそろったので、ここは白です`, [clue.cell]);
            } else if (can.length === clue.n) {
                for (const c of can) this.set(c, TRI, `となりの数字 ${clue.n} には、ここにも三角が要ります`, [clue.cell]);
            }
        }
        for (const around of map.points) {
            if (this.done()) return;
            const keep = supported(around, dom);
            around.forEach(({ cell }, i) => {
                const others = around.map(a => a.cell).filter(c => c !== cell);
                this.set(cell, keep[i], '角のまわりの白が長方形になる向きは、これだけです', others);
            });
        }
    }

    trial() {
        const { dom, map } = this;
        for (const c of map.white) {
            if (!(dom[c] & (dom[c] - 1))) continue;
            for (let v = 0; v <= 4; v++) {
                if (!(dom[c] >> v & 1)) continue;
                const copy = new Board(this.puzzle);
                copy.dom = dom.slice();
                copy.dom[c] = 1 << v;
                copy.run(1);
                if (!copy.bad) continue;
                const name = v ? `${CORNERS[v]}が黒い三角` : '白';
                this.set(c, ~(1 << v), `このマスを${name}にすると、進めていくと決まりに合わなくなります`, [c]);
                return;
            }
        }
    }

    run(level) {
        for (;;) {
            this.changed = false;
            this.basic();
            if (!this.changed && level >= 2 && !this.done()) this.trial();
            if (!this.changed || this.done()) return this;
        }
    }
}

const toValue = (mask) => (mask === 1 ? DOT : mask & (mask - 1) ? 0 : 31 - Math.clz32(mask));
const fromValues = (board, values) => {
    values?.forEach((v, c) => {
        if (v && board.puzzle.cells[c] === WHITE) board.set(c, v === DOT ? 1 : 1 << v, '');
    });
    return board;
};

// 理屈で解き進めた値（決まらないマスは 0）。矛盾すれば null
export function propagate(puzzle, values, level = 2) {
    const board = fromValues(new Board(puzzle), values).run(level);
    return board.bad ? null : board.dom.map((m, c) => (puzzle.cells[c] === WHITE ? toValue(m) : 0));
}

export function nextDeduction(puzzle, values) {
    for (let level = 1; level <= 2; level++) {
        const board = new Board(puzzle, (c, mask) => !values[c] && !(mask & (mask - 1)));
        fromValues(board, values);
        if (board.bad) return null;
        board.found = null;
        board.run(level);
        if (board.found) return { cell: board.found.cell, value: toValue(board.found.mask), why: board.found.why, related: board.found.related };
        if (board.bad) return null;
    }
    return null;
}

/**
 * まちがいのマス。strict なら、まだのマスも白として見る（解けたかの判定）。そうでなければ、決めたマスだけで言えることを返す
 */
export function violations(puzzle, values, strict = false) {
    const { points, clues } = layout(puzzle);
    const value = (c) => (values[c] === DOT ? 0 : values[c]);
    const open = (c) => !strict && !values[c];
    const bad = new Set();
    let reason = '';
    for (const clue of clues) {
        const triangles = clue.near.filter(c => value(c) > 0);
        const room = triangles.length + clue.near.filter(open).length;
        if (triangles.length > clue.n || room < clue.n) {
            bad.add(clue.cell);
            reason ||= `数字 ${clue.n} のまわりの三角が${triangles.length > clue.n ? '多すぎます' : '足りません'}`;
        }
    }
    for (const around of points) {
        if (around.some(a => open(a.cell))) continue;
        const ring = around.reduce((bits, a) => bits | WHITE_BITS[a.quad][value(a.cell)], 0);
        if (VALID[ring]) continue;
        around.forEach(a => bad.add(a.cell));
        reason ||= '白い部分が長方形にならない角があります';
    }
    return { cells: [...bad].sort((a, b) => a - b), reason };
}

export function countSolutions(puzzle, limit = 2, { random = null, maxNodes = 20000 } = {}) {
    let count = 0;
    let solution = null;
    let nodes = 0;
    const search = (dom) => {
        if (count >= limit || ++nodes > maxNodes) return;
        const board = new Board(puzzle);
        board.dom = dom;
        board.run(1);
        if (board.bad) return;
        let cell = -1;
        let size = 9;
        for (const c of board.map.white) {
            const m = board.dom[c];
            if (!(m & (m - 1))) continue;
            let n = 0;
            for (let v = 0; v <= 4; v++) n += m >> v & 1;
            if (n < size) { size = n; cell = c; }
        }
        if (cell < 0) {
            count++;
            solution ??= board.dom.map((m, c) => (puzzle.cells[c] === WHITE ? toValue(m) : 0));
            return;
        }
        const order = random ? [...shuffle([1, 2, 3, 4], random), 0] : [0, 1, 2, 3, 4];
        if (random && random() < 0.55) order.unshift(order.pop());
        for (const v of order) {
            if (!(board.dom[cell] >> v & 1)) continue;
            const next = board.dom.slice();
            next[cell] = 1 << v;
            search(next);
        }
    };
    search(new Board(puzzle).dom);
    return { count, solution };
}

export function generate(seed, difficulty) {
    const { width, height, level, black, hide } = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed);
    const size = width * height;
    const solved = (puzzle, l) => {
        const values = propagate(puzzle, null, l);
        return values !== null && puzzle.cells.every((n, c) => n !== WHITE || values[c]);
    };
    for (let attempt = 0; ; attempt++) {
        const cells = new Array(size).fill(WHITE);
        const count = Math.round(size * black) + randomInt(random, 3) - 1;
        for (const c of shuffle(cells.map((_, i) => i), random).slice(0, count)) cells[c] = BLACK;
        const found = countSolutions({ width, height, cells }, 1, { random, maxNodes: 120 }).solution;
        if (!found) continue;
        const { clues } = layout({ width, height, cells: cells.map(n => (n === BLACK ? 0 : n)) });
        const numbered = cells.slice();
        for (const clue of clues) numbered[clue.cell] = clue.near.filter(c => found[c] >= 1 && found[c] <= 4).length;
        const puzzle = { width, height, cells: numbered };
        const triangles = found.filter(v => v >= 1 && v <= 4).length;
        if (triangles < size * (attempt < 100 ? 0.2 : 0.1) || !solved(puzzle, level)) continue;
        // 上の段の手が要る盤を選ぶ
        const needMore = level > 1 && attempt < 150;
        let limit = Math.floor(count * hide);
        for (const c of shuffle(cells.map((n, i) => (n === BLACK ? i : -1)).filter(i => i >= 0), random)) {
            if (!limit) break;
            const n = puzzle.cells[c];
            puzzle.cells[c] = BLACK;
            if (solved(puzzle, level)) limit--;
            else puzzle.cells[c] = n;
        }
        if (needMore && solved(puzzle, level - 1)) continue;
        return puzzle;
    }
}
