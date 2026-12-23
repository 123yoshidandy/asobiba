/**
 * カクラス（Kakurasu）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 puzzle = { size, rows, cols }   rows[i] は上から i+1 行目の数字（右に書く）、cols[j] は左から j+1 列目の数字（下に書く）。答えは入れない
 * 状態 state  = { marks }              marks は 0（空き）・1（塗る）・2（印＝ここは塗らない）のマスごとの配列（マスの番号は 行*size+列）
 * 入力 input  = { type: 'mark', cell, value }   value は 0・1・2
 *
 * 決まり：各行の、塗ったマスの列の位置（左から 1、2、…）の合計が rows[i]。各列の、塗ったマスの行の位置（上から 1、2、…）の合計が cols[j]
 * 印（2）は「塗らない」と決めた目印で、判定には使わない（塗っていないマスは、印がなくても塗らない）
 *
 * 線（line）：0〜size-1 が行、size〜2*size-1 が列。どちらも「セルの並び・位置の重み 1..size・数字」を持つ
 */

import { createRandom } from '../../random.js';

export const SPECS = {
    easy: { size: 4, density: [0.4, 0.6] },
    normal: { size: 6, density: [0.4, 0.6] },
    hard: { size: 8, density: [0.4, 0.6] }
};

export const EMPTY = 0;
export const FILL = 1;
export const MARK = 2;

// 伝播の中では、0＝まだ・1＝塗る・2＝塗らない
const UNK = 0;
const IN = 1;
const OUT = 2;

export const targetOf = (puzzle, line) => (line < puzzle.size ? puzzle.rows[line] : puzzle.cols[line - puzzle.size]);

// 線のセルの番号（重み 1..size の順）
export function lineCells(size, line) {
    return line < size
        ? Array.from({ length: size }, (_, k) => line * size + k)
        : Array.from({ length: size }, (_, k) => k * size + (line - size));
}

export const lineName = (size, line) => (line < size ? `上から${line + 1}行目` : `左から${line - size + 1}列目`);

// 数字の合計（塗ったマスの位置の合計）。size 個の 0/1 の並びから
export const sumsOf = (size, fill) => {
    const rows = new Array(size).fill(0);
    const cols = new Array(size).fill(0);
    for (let i = 0; i < size * size; i++) {
        if (fill[i]) {
            rows[Math.floor(i / size)] += (i % size) + 1;
            cols[i % size] += Math.floor(i / size) + 1;
        }
    }
    return { rows, cols };
};

// 塗ったマスの状態（marks → 0/1 の配列）
export const filledOf = (state) => state.marks.map(m => (m === FILL ? 1 : 0));

// ---- 解の数え上げ（行ごとに、数字を作る塗り方を選び、列の残りで枝を刈る） ----

const maskSum = (mask, size) => {
    let s = 0;
    for (let j = 0; j < size; j++) if ((mask >> j) & 1) s += j + 1;
    return s;
};

// puzzle の解を limit 個まで数える。{ count, fill }（fill は最初の解の 0/1 の配列。なければ null）
export function countSolutions(puzzle, limit = 2) {
    const { size, rows, cols } = puzzle;
    const masksByRow = rows.map(target => {
        const list = [];
        for (let m = 0; m < 1 << size; m++) if (maskSum(m, size) === target) list.push(m);
        return list;
    });
    // i 行目から最後の行までの重みの合計（列の残りが、これを超えると届かない）
    const suffix = new Array(size + 1).fill(0);
    for (let i = size - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + i + 1;
    const need = cols.slice();
    const picked = new Array(size).fill(0);
    let count = 0;
    let first = null;
    const go = (i) => {
        if (count >= limit) return;
        if (i === size) {
            if (need.every(v => v === 0)) {
                count++;
                if (!first) first = picked.slice();
            }
            return;
        }
        for (const mask of masksByRow[i]) {
            let ok = true;
            for (let j = 0; j < size; j++) {
                const v = need[j] - (((mask >> j) & 1) ? i + 1 : 0);
                if (v < 0 || v > suffix[i + 1]) { ok = false; break; }
            }
            if (!ok) continue;
            for (let j = 0; j < size; j++) if ((mask >> j) & 1) need[j] -= i + 1;
            picked[i] = mask;
            go(i + 1);
            for (let j = 0; j < size; j++) if ((mask >> j) & 1) need[j] += i + 1;
            if (count >= limit) return;
        }
    };
    go(0);
    const fill = first ? Array.from({ length: size * size }, (_, k) => (first[Math.floor(k / size)] >> (k % size)) & 1) : null;
    return { count, fill };
}

// 唯一の解（0/1 の配列）。なければ null
const answerCache = new WeakMap();
export function solutionFill(puzzle) {
    if (!answerCache.has(puzzle)) {
        const { count, fill } = countSolutions(puzzle, 2);
        answerCache.set(puzzle, count === 1 ? fill : null);
    }
    return answerCache.get(puzzle);
}

// ---- 問題を作る ----

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const size = spec.size;
    const random = createRandom((seed >>> 0) * 2654435761 + size);
    const n = size * size;
    for (let round = 0; round < 2000; round++) {
        const [lo, hi] = spec.density;
        const p = lo + (hi - lo) * random();
        const fill = Array.from({ length: n }, () => (random() < p ? 1 : 0));
        const { rows, cols } = sumsOf(size, fill);
        // 空の行・列や、全部塗る行・列は、つまらないので避ける
        const total = (size * (size + 1)) / 2;
        if (rows.some(v => v === 0 || v === total) || cols.some(v => v === 0 || v === total)) continue;
        const puzzle = { size, rows, cols };
        if (countSolutions(puzzle, 2).count === 1) return puzzle;
    }
    throw new Error('問題を作れませんでした');
}

// ---- 判定 ----

// 線ごとの様子：塗った合計・空き（印のないマス）の重みの合計
export function lineStatus(puzzle, marks) {
    const { size } = puzzle;
    return Array.from({ length: 2 * size }, (_, line) => {
        const cells = lineCells(size, line);
        let sum = 0;
        let free = 0;
        cells.forEach((cell, k) => {
            if (marks[cell] === FILL) sum += k + 1;
            else if (marks[cell] === EMPTY) free += k + 1;
        });
        const target = targetOf(puzzle, line);
        return { line, cells, target, sum, max: sum + free, ok: sum === target, over: sum > target, short: sum + free < target };
    });
}

// { solved, errors }：errors は、いまの時点でまちがいのマス（超えた線の塗ったマス・届かなくなった線の印のマス）
export function judge(puzzle, state) {
    const status = lineStatus(puzzle, state.marks);
    const errors = new Set();
    for (const s of status) {
        if (s.over) s.cells.forEach(c => { if (state.marks[c] === FILL) errors.add(c); });
        if (s.short) s.cells.forEach(c => { if (state.marks[c] === MARK) errors.add(c); });
    }
    return { solved: status.every(s => s.ok), errors: [...errors].sort((a, b) => a - b), status };
}

// ---- 理屈で決まるマス ----

// marks → 伝播の状態（印は「塗らない」）
export const statusOf = (puzzle, marks) => marks.map(m => (m === FILL ? IN : m === MARK ? OUT : UNK));

// 線 1 本で、残りの数字を作れる塗り方（まだのマスの部分集合）の数え上げ。cells のうち st が UNK のもの
// 返す：{ unknown（[{cell, weight}]）, remaining, combos（部分集合の個数）, always（全部の組み合わせで塗るマスの集合）, never（どの組み合わせでも塗らないマス） }
function analyseLine(puzzle, st, line) {
    const cells = lineCells(puzzle.size, line);
    let inSum = 0;
    const unknown = [];
    cells.forEach((cell, k) => {
        if (st[cell] === IN) inSum += k + 1;
        else if (st[cell] === UNK) unknown.push({ cell, weight: k + 1 });
    });
    const remaining = targetOf(puzzle, line) - inSum;
    const u = unknown.length;
    let combos = 0;
    let always = (1 << u) - 1;
    let any = 0;
    if (remaining >= 0) {
        for (let m = 0; m < 1 << u; m++) {
            let s = 0;
            for (let b = 0; b < u; b++) if ((m >> b) & 1) s += unknown[b].weight;
            if (s !== remaining) continue;
            combos++;
            always &= m;
            any |= m;
        }
    }
    return { unknown, remaining, combos, always, any };
}

// 1 手で決まるマスの一覧（線ごとに、残りの数字を作る組み合わせを全部調べて、共通して塗る・共通して塗らないマス）
// 返す：{ contradiction: true } か、[{ cell, value（1 塗る・0 塗らない）, line, rule, remaining, weight }]
export function directDeductions(puzzle, st) {
    const out = [];
    const seen = new Set();
    for (let line = 0; line < 2 * puzzle.size; line++) {
        const a = analyseLine(puzzle, st, line);
        if (a.unknown.length === 0 && a.remaining !== 0) return { contradiction: true };
        if (a.combos === 0) return { contradiction: true };
        const totalFree = a.unknown.reduce((s, x) => s + x.weight, 0);
        a.unknown.forEach((x, b) => {
            const must = (a.always >> b) & 1;
            const never = !((a.any >> b) & 1);
            if (!must && !never) return;
            if (seen.has(`${x.cell}:${must ? 1 : 0}`)) return;
            // 同じマスが行と列の両方から別の値に決まれば矛盾（伝播の側で見つかる）
            seen.add(`${x.cell}:${must ? 1 : 0}`);
            let rule;
            if (must) rule = a.remaining === totalFree ? 'all' : 'in';
            else rule = a.remaining === 0 ? 'zero' : x.weight > a.remaining ? 'big' : 'out';
            out.push({ cell: x.cell, value: must ? 1 : 0, line, rule, remaining: a.remaining, weight: x.weight });
        });
    }
    // 行と列で食い違うマスがあれば矛盾
    const byCell = new Map();
    for (const d of out) {
        if (byCell.has(d.cell) && byCell.get(d.cell) !== d.value) return { contradiction: true };
        byCell.set(d.cell, d.value);
    }
    return out;
}

// 簡単な理屈（残りが 0・全部塗る・大きすぎる）を先に、そのほかの組み合わせの理屈をあとに並べる
const RULE_ORDER = { zero: 0, all: 0, big: 1, in: 2, out: 2 };
export const sortDeductions = (list) => list.slice().sort((a, b) => RULE_ORDER[a.rule] - RULE_ORDER[b.rule]);

// 伝播：理屈で決まるマスを繰り返し決める。{ st, contradiction }
export function propagate(puzzle, start) {
    const st = start.slice();
    for (let guard = 0; guard < 200; guard++) {
        const d = directDeductions(puzzle, st);
        if (d.contradiction) return { st, contradiction: true };
        const fresh = d.filter(x => st[x.cell] === UNK);
        if (fresh.length === 0) return { st, contradiction: false };
        for (const x of fresh) st[x.cell] = x.value === 1 ? IN : OUT;
    }
    return { st, contradiction: false };
}

// 先読み：まだのマスを塗る（塗らない）と仮定して伝播し、矛盾すれば逆に決まる。{ cell, value, kind }
export function lookaheadDeduction(puzzle, st) {
    for (let cell = 0; cell < st.length; cell++) {
        if (st[cell] !== UNK) continue;
        for (const value of [1, 0]) {
            const trial = st.slice();
            trial[cell] = value === 1 ? IN : OUT;
            if (propagate(puzzle, trial).contradiction) return { cell, value: 1 - value };
        }
    }
    return null;
}

// 理屈で決まる手が、いくつの手で全部解けるかの目安（ステージ作りに使う）
export function effortOf(puzzle) {
    let st = new Array(puzzle.size * puzzle.size).fill(UNK);
    let total = 0;
    for (let guard = 0; guard < 400; guard++) {
        if (st.every(v => v !== UNK)) return total;
        const d = directDeductions(puzzle, st);
        const fresh = Array.isArray(d) ? d.filter(x => st[x.cell] === UNK) : [];
        if (fresh.length) { st[fresh[0].cell] = fresh[0].value === 1 ? IN : OUT; total += 1; continue; }
        const look = lookaheadDeduction(puzzle, st);
        if (look) { st[look.cell] = look.value === 1 ? IN : OUT; total += 4; continue; }
        const answer = solutionFill(puzzle);
        const cell = st.findIndex(v => v === UNK);
        st[cell] = answer[cell] ? IN : OUT;
        total += 10;
    }
    return total;
}

// 赤くした所が反している決まりを、1つだけ短く言う（いくつもあるときは、場所が見て分かるものを先に）。まちがいがなければ null
export function errorReason(puzzle, state) {
    const status = lineStatus(puzzle, state.marks);
    if (status.some(s => s.over)) return '塗ったマスの和が、数字を超えています';
    return status.some(s => s.short) ? '数字に届かなくなった行か列があります' : null;
}
