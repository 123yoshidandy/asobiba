/**
 * 磁石の向きのロジック（DOM に触れない。サーバーとテストも読む）
 *
 * 問題  { width, height, pairs, rows, cols }
 *       pairs はマスごとの、同じ板のもう一方のマス。rows・cols は行・列ごとの [＋の数, −の数]（-1 は書かない）
 * 状態  { values }  マスごとに 0 空き・1 ＋・2 −・3 磁石なし。板の2マスは、いつも組になる
 * 入力  { type: 'set', cell, value }
 *
 * 決まり：板には＋と−の磁石か、何もない板が入る。同じ極は縦横に隣り合わない。行と列の外の数は、その列の＋と−の数
 * 解く手（level）：1＝隣の極・数がそろった列・残りがぴったりの列、2＝隣り合わずに置ける最大の数、3＝仮に置いて矛盾を見る
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

export const PLUS = 1;
export const MINUS = 2;
export const NONE = 3;
export const SPECS = {
    easy: { width: 4, height: 5, level: 1, hide: false, blank: 0.2 },
    normal: { width: 6, height: 6, level: 2, hide: true, blank: 0.2 },
    hard: { width: 6, height: 7, level: 3, hide: true, blank: 0.22 }
};
const BIT = [0, 1, 2, 4];
const ALL = 7;
const swap = (mask) => ((mask & 1) << 1) | ((mask & 2) >> 1) | (mask & 4);
const SIGN = ['', '＋', '−'];

const cache = new Map();
export function geometry(width, height) {
    const key = `${width}x${height}`;
    if (!cache.has(key)) {
        const near = Array.from({ length: width * height }, (_, c) => {
            const x = c % width;
            const y = Math.floor(c / width);
            return [x > 0 && c - 1, x < width - 1 && c + 1, y > 0 && c - width, y < height - 1 && c + width].filter(d => d !== false);
        });
        const lines = [
            ...Array.from({ length: height }, (_, y) => ({ kind: 'rows', index: y, label: `上から${y + 1}行目`, cells: Array.from({ length: width }, (_, x) => y * width + x) })),
            ...Array.from({ length: width }, (_, x) => ({ kind: 'cols', index: x, label: `左から${x + 1}列目`, cells: Array.from({ length: height }, (_, y) => y * width + x) }))
        ];
        cache.set(key, { near, lines });
    }
    return cache.get(key);
}

class Board {
    constructor(puzzle, values, stop) {
        this.puzzle = puzzle;
        this.geo = geometry(puzzle.width, puzzle.height);
        this.dom = new Array(puzzle.width * puzzle.height).fill(ALL);
        this.stop = stop;
        this.found = null;
        this.bad = false;
        this.changed = false;
        values?.forEach((v, c) => { if (v) this.dom[c] &= BIT[v]; });
        values?.forEach((v, c) => { if (v) this.dom[puzzle.pairs[c]] &= swap(BIT[v]); });
        if (this.dom.includes(0)) this.bad = true;
    }

    set(cell, mask, why, related = []) {
        const next = this.dom[cell] & mask;
        if (next === this.dom[cell]) return;
        this.dom[cell] = next;
        this.changed = true;
        if (!next) { this.bad = true; return; }
        const partner = this.puzzle.pairs[cell];
        const other = this.dom[partner] & swap(next);
        if (other !== this.dom[partner]) {
            this.dom[partner] = other;
            if (!other) this.bad = true;
        }
        if (!this.found && this.stop) {
            const hit = [cell, partner].find(c => this.stop(c, this.dom[c]));
            if (hit !== undefined) this.found = { cell: hit, mask: this.dom[hit], why, related };
        }
    }

    done() { return this.bad || this.found; }

    basic() {
        const { dom, puzzle, geo } = this;
        for (let c = 0; c < dom.length && !this.done(); c++) {
            if (dom[c] !== 1 && dom[c] !== 2) continue;
            const s = dom[c] === 1 ? PLUS : MINUS;
            for (const d of geo.near[c]) this.set(d, ALL & ~BIT[s], `同じ極は隣り合えないので、${SIGN[s]}の隣は${SIGN[s]}になりません`, [c]);
        }
        for (const line of geo.lines) {
            for (const s of [PLUS, MINUS]) {
                if (this.done()) return;
                const k = puzzle[line.kind][line.index][s - 1];
                if (k < 0) continue;
                const fixed = line.cells.filter(c => dom[c] === BIT[s]).length;
                const open = line.cells.filter(c => dom[c] & BIT[s]);
                if (fixed > k || open.length < k) { this.bad = true; return; }
                if (fixed === k) {
                    for (const c of open) if (dom[c] !== BIT[s]) this.set(c, ALL & ~BIT[s], `${line.label}の${SIGN[s]}は${k}個がそろったので、ほかは${SIGN[s]}になりません`, line.cells);
                } else if (open.length === k) {
                    for (const c of open) this.set(c, BIT[s], `${line.label}の${SIGN[s]}は${k}個。置ける所がちょうど${k}マスなので、全部${SIGN[s]}です`, line.cells);
                }
            }
        }
    }

    // 隣り合わせにできないことを考えて、列に置ける数の上限を見る
    capacity() {
        const { dom, puzzle, geo } = this;
        for (const line of geo.lines) {
            for (const s of [PLUS, MINUS]) {
                if (this.done()) return;
                const k = puzzle[line.kind][line.index][s - 1];
                if (k < 0) continue;
                const most = (skip) => {
                    let off = 0;
                    let on = -99;
                    for (const c of line.cells) {
                        const must = dom[c] === BIT[s];
                        const can = c !== skip && (dom[c] & BIT[s]);
                        [off, on] = [must ? -99 : Math.max(off, on), can ? off + 1 : -99];
                    }
                    return Math.max(off, on);
                };
                const total = most(-1);
                if (total < k) { this.bad = true; return; }
                if (total > k) continue;
                for (const c of line.cells) {
                    if (dom[c] !== BIT[s] && (dom[c] & BIT[s]) && most(c) < k) {
                        this.set(c, BIT[s], `${line.label}の${SIGN[s]}は${k}個。隣り合わずに${k}個置くには、このマスを外せません`, line.cells);
                        if (this.done()) return;
                    }
                }
            }
        }
    }

    trial() {
        const { dom } = this;
        for (let c = 0; c < dom.length; c++) {
            if ((dom[c] & (dom[c] - 1)) === 0) continue;
            for (const v of [PLUS, MINUS, NONE]) {
                if (!(dom[c] & BIT[v])) continue;
                const copy = new Board(this.puzzle);
                copy.dom = dom.slice();
                copy.set(c, BIT[v], '');
                copy.run(2);
                if (!copy.bad) continue;
                const name = v === NONE ? '磁石なし' : SIGN[v];
                this.set(c, ALL & ~BIT[v], `このマスを${name}にすると、進めていくと決まりに合わなくなります`, [c]);
                return;
            }
        }
    }

    run(level) {
        for (;;) {
            this.changed = false;
            this.basic();
            if (!this.changed && level >= 2 && !this.done()) this.capacity();
            if (!this.changed && level >= 3 && !this.done()) this.trial();
            if (!this.changed || this.done()) return this;
        }
    }
}

const toValue = (mask) => (mask === 1 ? PLUS : mask === 2 ? MINUS : mask === 4 ? NONE : 0);

// 理屈で解き進めた値（決まらないマスは 0）。矛盾すれば null
export function propagate(puzzle, values, level = 3) {
    const board = new Board(puzzle, values).run(level);
    return board.bad ? null : board.dom.map(toValue);
}

// 次に決まるマス { cell, value, why, related }。なければ null
export function nextDeduction(puzzle, values) {
    for (let level = 1; level <= 3; level++) {
        const board = new Board(puzzle, values, (c, mask) => !values[c] && toValue(mask) > 0);
        board.run(level);
        if (board.found) return { cell: board.found.cell, value: toValue(board.found.mask), why: board.found.why, related: board.found.related };
        if (board.bad) return null;
    }
    return null;
}

// 決まりを破っているマス（書いてある分だけで言えるもの）
export function violations(puzzle, values) {
    const { near, lines } = geometry(puzzle.width, puzzle.height);
    const bad = new Set();
    let reason = '';
    values.forEach((v, c) => {
        if (v !== PLUS && v !== MINUS) return;
        for (const d of near[c]) {
            if (values[d] !== v) continue;
            bad.add(c);
            bad.add(d);
            reason ||= `${SIGN[v]}と${SIGN[v]}が隣り合っています`;
        }
    });
    for (const line of lines) {
        for (const s of [PLUS, MINUS]) {
            const k = puzzle[line.kind][line.index][s - 1];
            if (k < 0) continue;
            const fixed = line.cells.filter(c => values[c] === s);
            const open = line.cells.filter(c => values[c] === s || !values[c]).length;
            if (fixed.length > k) {
                fixed.forEach(c => bad.add(c));
                reason ||= `${line.label}の${SIGN[s]}が多すぎます`;
            } else if (open < k) {
                line.cells.forEach(c => bad.add(c));
                reason ||= `${line.label}の${SIGN[s]}が足りなくなります`;
            }
        }
    }
    return { cells: [...bad].sort((a, b) => a - b), reason };
}

export function countSolutions(puzzle, limit = 2) {
    let count = 0;
    let solution = null;
    let nodes = 0;
    const search = (dom) => {
        const board = new Board(puzzle);
        board.dom = dom;
        board.run(2);
        if (board.bad || ++nodes > 20000) return;
        const cell = board.dom.findIndex(m => m & (m - 1));
        if (cell < 0) {
            count++;
            solution ??= board.dom.map(toValue);
            return;
        }
        for (const v of [PLUS, MINUS, NONE]) {
            if (count >= limit) return;
            if (!(board.dom[cell] & BIT[v])) continue;
            const next = board.dom.slice();
            next[cell] = BIT[v];
            next[puzzle.pairs[cell]] &= swap(BIT[v]);
            if (next[puzzle.pairs[cell]]) search(next);
        }
    };
    search(new Array(puzzle.width * puzzle.height).fill(ALL));
    return { count, solution };
}

// 板の敷き方：縦の板を並べた形から、2×2 の向きの入れ替えをくり返す
function tiling(width, height, random) {
    const pairs = new Array(width * height);
    const link = (a, b) => { pairs[a] = b; pairs[b] = a; };
    if (height % 2 === 0) {
        for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x++) link(y * width + x, (y + 1) * width + x);
    } else {
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x += 2) link(y * width + x, y * width + x + 1);
    }
    for (let i = 0; i < width * height * 20; i++) {
        const a = randomInt(random, height - 1) * width + randomInt(random, width - 1);
        const [b, c, d] = [a + 1, a + width, a + width + 1];
        if (pairs[a] === b && pairs[c] === d) { link(a, c); link(b, d); }
        else if (pairs[a] === c && pairs[b] === d) { link(a, b); link(c, d); }
    }
    return pairs;
}

export function generate(seed, difficulty) {
    const { width, height, level, hide, blank } = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed);
    const { near, lines } = geometry(width, height);
    const solved = (puzzle, l) => propagate(puzzle, null, l)?.every(Boolean);
    for (let attempt = 0; ; attempt++) {
        const pairs = tiling(width, height, random);
        const values = new Array(width * height).fill(0);
        for (const c of shuffle(values.map((_, i) => i), random)) {
            if (values[c]) continue;
            const p = pairs[c];
            const fits = (cell, s) => near[cell].every(d => values[d] !== s);
            const options = [PLUS, MINUS].filter(s => fits(c, s) && fits(p, 3 - s));
            const s = options.length && random() >= blank ? options[randomInt(random, options.length)] : NONE;
            values[c] = s;
            values[p] = s === NONE ? NONE : 3 - s;
        }
        const clue = (line) => [PLUS, MINUS].map(s => line.cells.filter(c => values[c] === s).length);
        const puzzle = { width, height, pairs, rows: lines.filter(l => l.kind === 'rows').map(clue), cols: lines.filter(l => l.kind === 'cols').map(clue) };
        // 盤を作り直す回数の上限を超えたら、手の深さの条件をゆるめる
        const max = attempt < 200 ? level : 3;
        if (!solved(puzzle, max)) continue;
        if (hide) {
            let hidden = 0;
            const limit = Math.floor((width + height) * 2 * (level === 3 ? 0.4 : 0.25));
            for (const i of shuffle(Array.from({ length: (width + height) * 2 }, (_, i) => i), random)) {
                if (hidden >= limit) break;
                const line = lines[Math.floor(i / 2)];
                const pair = puzzle[line.kind][line.index];
                const keep = pair[i % 2];
                pair[i % 2] = -1;
                if (solved(puzzle, max)) hidden++;
                else pair[i % 2] = keep;
            }
        }
        // 上の段の手が要る盤を選ぶ
        if (level > 1 && attempt < 40 && solved(puzzle, level - 1)) continue;
        return puzzle;
    }
}
