/**
 * 白丸と黒丸のロジック（DOM に触れない。サーバーとテストも読む）
 *
 * 問題  { size, right, down, givens }
 *       right はマスと右のとなりの間、down は下のとなりとの間の丸（0 なし・1 白丸・2 黒丸）。givens は最初の数字（0 は空き）
 * 状態  { values, notes }  values は最初の数字も含むマスごとの数字。notes はマスごとのメモの数の並び
 * 入力  { type: 'set' | 'note', cell, value }
 *
 * 決まり：行と列に 1〜N を1つずつ。白丸は差が1、黒丸は片方がもう片方の2倍。丸がない所は、どちらでもない
 * 解く手（level）：1＝丸のとなりどうし・行と列の残り、2＝同じ2つの候補の組、3＝仮に置いて矛盾を見る
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

export const SPECS = {
    easy: { size: 4, level: 1 },
    normal: { size: 5, level: 2 },
    hard: { size: 6, level: 3 }
};
export const NO_DOT = 0;
export const WHITE_DOT = 1;
export const BLACK_DOT = 2;

export const allows = (dot, a, b) => {
    const step = Math.abs(a - b) === 1;
    const twice = a === 2 * b || b === 2 * a;
    return dot === WHITE_DOT ? step : dot === BLACK_DOT ? twice : !step && !twice;
};

const lineCache = new Map();
export function lines(size) {
    if (!lineCache.has(size)) {
        const range = Array.from({ length: size }, (_, i) => i);
        lineCache.set(size, [
            ...range.map(y => ({ label: `上から${y + 1}行目`, cells: range.map(x => y * size + x) })),
            ...range.map(x => ({ label: `左から${x + 1}列目`, cells: range.map(y => y * size + x) }))
        ]);
    }
    return lineCache.get(size);
}

export function edges(puzzle) {
    const { size, right, down } = puzzle;
    const list = [];
    for (let c = 0; c < size * size; c++) {
        if (c % size < size - 1) list.push({ a: c, b: c + 1, dot: right[c] });
        if (c < size * (size - 1)) list.push({ a: c, b: c + size, dot: down[c] });
    }
    return list;
}

// support[dot][mask]：となりの候補が mask のとき、こちらに残れる数のビット
const supportCache = new Map();
function support(size) {
    if (!supportCache.has(size)) {
        supportCache.set(size, [NO_DOT, WHITE_DOT, BLACK_DOT].map(dot => Array.from({ length: 1 << size }, (_, mask) => {
            let out = 0;
            for (let a = 1; a <= size; a++) {
                for (let b = 1; b <= size; b++) {
                    if (mask >> (b - 1) & 1 && a !== b && allows(dot, a, b)) out |= 1 << (a - 1);
                }
            }
            return out;
        })));
    }
    return supportCache.get(size);
}

const single = (m) => m && !(m & (m - 1));
const toValue = (m) => (single(m) ? 32 - Math.clz32(m) : 0);
const REASON = {
    1: '白丸のとなりは、差が1の数だけです',
    2: '黒丸のとなりは、2倍か半分の数だけです',
    0: '丸がないので、差が1や2倍になる数は入りません'
};

class Board {
    constructor(puzzle, values, stop) {
        this.puzzle = puzzle;
        this.size = puzzle.size;
        this.dom = new Array(this.size ** 2).fill((1 << this.size) - 1);
        this.stop = stop;
        this.found = null;
        this.bad = false;
        this.changed = false;
        puzzle.givens.forEach((v, c) => { if (v) this.dom[c] = 1 << (v - 1); });
        values?.forEach((v, c) => { if (v) this.dom[c] &= 1 << (v - 1); });
        if (this.dom.includes(0)) this.bad = true;
        this.edges = edges(puzzle);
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
        const { dom, size } = this;
        const table = support(size);
        for (const line of lines(size)) {
            for (const c of line.cells) {
                if (this.done()) return;
                if (!single(dom[c])) continue;
                for (const d of line.cells) if (d !== c) this.set(d, ~dom[c], `${line.label}の残りの数は、これだけです`, line.cells);
            }
            for (let v = 1; v <= size; v++) {
                if (this.done()) return;
                const spots = line.cells.filter(c => dom[c] >> (v - 1) & 1);
                if (!spots.length) { this.bad = true; return; }
                if (spots.length === 1) this.set(spots[0], 1 << (v - 1), `${line.label}で ${v} が入るのは、ここだけです`, line.cells);
            }
        }
        for (const { a, b, dot } of this.edges) {
            if (this.done()) return;
            this.set(a, table[dot][dom[b]], REASON[dot], [b]);
            this.set(b, table[dot][dom[a]], REASON[dot], [a]);
        }
    }

    // 同じ2つの候補を持つ2マスがあれば、その2つは列のほかのマスに入らない
    pairs() {
        const { dom, size } = this;
        for (const line of lines(size)) {
            for (const c of line.cells) {
                const m = dom[c];
                const rest = m & (m - 1);
                if (!rest || rest & (rest - 1)) continue;
                const same = line.cells.filter(d => dom[d] === m);
                if (same.length !== 2) continue;
                for (const d of line.cells) {
                    if (same.includes(d)) continue;
                    this.set(d, ~m, `${line.label}は、候補が同じ2つだけの別の2マスがその数を使うので、ここには入りません`, same);
                    if (this.done()) return;
                }
            }
        }
    }

    trial() {
        const { dom, size } = this;
        const order = dom.map((_, c) => c).filter(c => !single(dom[c])).sort((a, b) => bitCount(dom[a]) - bitCount(dom[b]));
        for (const c of order) {
            for (let v = 1; v <= size; v++) {
                if (!(dom[c] >> (v - 1) & 1)) continue;
                const copy = new Board(this.puzzle);
                copy.dom = dom.slice();
                copy.dom[c] = 1 << (v - 1);
                copy.run(2);
                if (!copy.bad) continue;
                this.set(c, ~(1 << (v - 1)), `このマスに ${v} を入れると、進めていくと決まりに合わなくなります`, [c]);
                return;
            }
        }
    }

    run(level) {
        for (;;) {
            this.changed = false;
            this.basic();
            if (!this.changed && level >= 2 && !this.done()) this.pairs();
            if (!this.changed && level >= 3 && !this.done()) this.trial();
            if (!this.changed || this.done()) return this;
        }
    }
}

const bitCount = (m) => { let n = 0; for (; m; m &= m - 1) n++; return n; };

export function propagate(puzzle, values, level = 3) {
    const board = new Board(puzzle, values).run(level);
    return board.bad ? null : board.dom.map(toValue);
}

export function nextDeduction(puzzle, values) {
    for (let level = 1; level <= 3; level++) {
        const board = new Board(puzzle, values, (c, m) => !values[c] && single(m));
        // はじめから1つに決まっているマス
        const ready = board.dom.findIndex((m, c) => !values[c] && single(m));
        if (ready >= 0) return { cell: ready, value: toValue(board.dom[ready]), why: '残りの数は、これだけです', related: [] };
        board.run(level);
        if (board.found) return { cell: board.found.cell, value: toValue(board.found.mask), why: board.found.why, related: board.found.related };
        if (board.bad) return null;
    }
    return null;
}

export function violations(puzzle, values) {
    const bad = new Set();
    let reason = '';
    for (const line of lines(puzzle.size)) {
        for (let i = 0; i < line.cells.length; i++) {
            for (let j = i + 1; j < line.cells.length; j++) {
                const [a, b] = [line.cells[i], line.cells[j]];
                if (!values[a] || values[a] !== values[b]) continue;
                bad.add(a);
                bad.add(b);
                reason ||= `${line.label}に ${values[a]} が2つあります`;
            }
        }
    }
    for (const { a, b, dot } of edges(puzzle)) {
        if (!values[a] || !values[b] || allows(dot, values[a], values[b])) continue;
        bad.add(a);
        bad.add(b);
        const pair = `${values[a]} と ${values[b]}`;
        reason ||= dot === WHITE_DOT ? `白丸なのに ${pair} の差が1ではありません` : dot === BLACK_DOT ? `黒丸なのに ${pair} が2倍の関係ではありません` : `丸がないのに ${pair} は差が1か2倍です`;
    }
    return { cells: [...bad].sort((a, b) => a - b), reason };
}

export function countSolutions(puzzle, limit = 2) {
    let count = 0;
    let solution = null;
    let nodes = 0;
    const search = (dom) => {
        if (count >= limit || ++nodes > 20000) return;
        const board = new Board(puzzle);
        board.dom = dom;
        board.run(1);
        if (board.bad) return;
        let cell = -1;
        board.dom.forEach((m, c) => { if (!single(m) && (cell < 0 || bitCount(m) < bitCount(board.dom[cell]))) cell = c; });
        if (cell < 0) {
            count++;
            solution ??= board.dom.map(toValue);
            return;
        }
        for (let v = 1; v <= puzzle.size; v++) {
            if (!(board.dom[cell] >> (v - 1) & 1)) continue;
            const next = board.dom.slice();
            next[cell] = 1 << (v - 1);
            search(next);
        }
    };
    search(new Board(puzzle).dom);
    return { count, solution };
}

export function generate(seed, difficulty) {
    const { size, level } = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed);
    const n = size * size;
    const solved = (puzzle, l) => propagate(puzzle, null, l)?.every(Boolean);
    for (let attempt = 0; ; attempt++) {
        // 行・列・数を入れ替えたラテン方陣
        const [rows, cols, nums] = [0, 1, 2].map(() => shuffle(Array.from({ length: size }, (_, i) => i), random));
        const grid = Array.from({ length: n }, (_, c) => nums[(rows[Math.floor(c / size)] + cols[c % size]) % size] + 1);
        const dot = (a, b) => {
            const options = [WHITE_DOT, BLACK_DOT].filter(d => allows(d, a, b));
            return options.length ? options[randomInt(random, options.length)] : NO_DOT;
        };
        const puzzle = {
            size,
            right: grid.map((v, c) => (c % size < size - 1 ? dot(v, grid[c + 1]) : NO_DOT)),
            down: grid.map((v, c) => (c < n - size ? dot(v, grid[c + size]) : NO_DOT)),
            givens: new Array(n).fill(0)
        };
        // 解けるようになるまで数字を足し、そのあと要らない数字を消す
        const added = [];
        for (const c of shuffle(grid.map((_, i) => i), random)) {
            if (solved(puzzle, level)) break;
            const values = propagate(puzzle, null, level);
            if (values?.[c]) continue;
            puzzle.givens[c] = grid[c];
            added.push(c);
        }
        for (const c of added) {
            puzzle.givens[c] = 0;
            if (!solved(puzzle, level)) puzzle.givens[c] = grid[c];
        }
        const givens = puzzle.givens.filter(Boolean).length;
        if (givens > size && attempt < 30) continue;
        // 上の段の手が要る盤を選ぶ
        if (level > 1 && attempt < 30 && solved(puzzle, level - 1)) continue;
        return puzzle;
    }
}
