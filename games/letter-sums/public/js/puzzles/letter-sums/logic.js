/**
 * 文字の計算（覆面算のたし算）のロジック。DOM に触れない
 *
 * 問題：{ words: [足される語…, 答えの語], glyphs: [文字…], givens: [数字か -1] }（givens と状態の並びは glyphs と同じ）
 * 状態：{ values: [決めた数字か -1], elim: [消した候補のビット] }
 * 候補（domains）は、文字ごとの 10 ビット
 */

import { createRandom, randomInt, shuffle } from '../../random.js';

export const ALL = 0x3ff;
export const bit = (d) => 1 << d;
export const digitsOf = (mask) => Array.from({ length: 10 }, (_, d) => d).filter(d => mask & bit(d));
export const sizeOf = (mask) => digitsOf(mask).length;

const KANA = [...'あいうえおかきくけこすせそたつてとなにのひふまみむもやゆよら'];
const MARKS = [...'●▲■◆★✚☾♪☂✿'];

// words の形：terms は足される数の個数、len は桁数の幅、letters は文字の種類、givens は初めから分かる数の下限と上限
export const SPECS = {
    easy: { terms: 2, len: [3, 3], letters: [5, 7], givens: [3, 5] },
    normal: { terms: 2, len: [4, 4], letters: [7, 9], givens: [1, 2] },
    hard: { terms: 3, len: [3, 4], letters: [8, 10], givens: [0, 1] }
};

// 位ごとの形（右から）：{ addends: [文字の番号], result: 文字の番号 }
export function columnsOf(puzzle) {
    const index = new Map(puzzle.glyphs.map((g, i) => [g, i]));
    const words = puzzle.words.map(w => [...w]);
    const result = words[words.length - 1];
    const addends = words.slice(0, -1);
    return result.map((_, k) => ({
        addends: addends.filter(w => k < w.length).map(w => index.get(w[w.length - 1 - k])),
        result: index.get(result[result.length - 1 - k])
    }));
}

export const leadsOf = (puzzle) => new Set(puzzle.words.filter(w => [...w].length > 1).map(w => puzzle.glyphs.indexOf([...w][0])));

// 解を limit まで数える。右の位から順に、出てきた文字へ数字を入れていく
export function countSolutions(puzzle, limit = 2, givens = puzzle.givens) {
    const columns = columnsOf(puzzle);
    const leads = leadsOf(puzzle);
    const values = givens.slice();
    const used = new Set(values.filter(v => v >= 0));
    let count = 0;
    let solution = null;
    if (used.size !== values.filter(v => v >= 0).length || [...leads].some(i => values[i] === 0)) return { count, solution };
    const assign = (i, d, next) => {
        if (used.has(d) || (d === 0 && leads.has(i))) return;
        values[i] = d;
        used.add(d);
        next();
        used.delete(d);
        values[i] = -1;
    };
    const column = (k, at, carry) => {
        if (count >= limit) return;
        if (k === columns.length) {
            if (carry === 0) {
                count++;
                solution ??= values.slice();
            }
            return;
        }
        const { addends, result } = columns[k];
        if (at < addends.length) {
            const i = addends[at];
            if (values[i] >= 0) return column(k, at + 1, carry);
            for (let d = 0; d < 10; d++) assign(i, d, () => column(k, at + 1, carry));
            return;
        }
        const sum = addends.reduce((s, i) => s + values[i], carry);
        const digit = sum % 10;
        const next = () => column(k + 1, 0, Math.floor(sum / 10));
        if (values[result] >= 0) {
            if (values[result] === digit) next();
        } else assign(result, digit, next);
    };
    column(0, 0, 0);
    return { count, solution };
}

// ---------- 推理 ----------

// 1つに決まった文字の数字を、ほかの文字の候補から外す。どれかが空になれば false
export function exclude(domains) {
    for (let changed = true; changed;) {
        changed = false;
        for (let i = 0; i < domains.length; i++) {
            const d = domains[i];
            if (!d) return false;
            if (d & (d - 1)) continue;
            for (let j = 0; j < domains.length; j++) {
                if (j !== i && domains[j] & d) {
                    domains[j] &= ~d;
                    changed = true;
                }
            }
        }
    }
    return domains.every(Boolean);
}

// 1つの位で成り立つ組を全部調べる。戻り値：文字・繰り上がりごとの、使える値
function supports(column, domains, carryIn, carryOut) {
    const letters = [...new Set([...column.addends, column.result])];
    const found = new Map(letters.map(i => [i, 0]));
    let inMask = 0;
    let outMask = 0;
    const chosen = new Map();
    const walk = (at, used) => {
        if (at < letters.length) {
            const i = letters[at];
            for (let d = 0; d < 10; d++) {
                if (!(domains[i] & bit(d)) || used & bit(d)) continue;
                chosen.set(i, d);
                walk(at + 1, used | bit(d));
            }
            return;
        }
        for (let c = 0; c < 4; c++) {
            if (!(carryIn & bit(c))) continue;
            const sum = column.addends.reduce((s, i) => s + chosen.get(i), c);
            const out = Math.floor(sum / 10);
            if (sum % 10 !== chosen.get(column.result) || !(carryOut & bit(out))) continue;
            inMask |= bit(c);
            outMask |= bit(out);
            for (const i of letters) found.set(i, found.get(i) | bit(chosen.get(i)));
        }
    };
    walk(0, 0);
    return { found, inMask, outMask };
}

// 文字の候補はそのままで、繰り上がりの候補だけを絞る。成り立たなければ null
function carriesOf(columns, domains) {
    const carries = Array.from({ length: columns.length + 1 }, (_, k) => (k === 0 || k === columns.length ? 1 : 0b111));
    for (let changed = true; changed;) {
        changed = false;
        for (let k = 0; k < columns.length; k++) {
            const { inMask, outMask } = supports(columns[k], domains, carries[k], carries[k + 1]);
            if (!inMask) return null;
            if (inMask !== carries[k] || outMask !== carries[k + 1]) {
                carries[k] = inMask;
                carries[k + 1] = outMask;
                changed = true;
            }
        }
    }
    return carries;
}

// 次の一歩：どれかの位で使えない候補。{ column, letter, removed } か null。成り立たなければ { broken: true }
function columnStep(columns, domains) {
    const carries = carriesOf(columns, domains);
    if (!carries) return { broken: true };
    for (let k = 0; k < columns.length; k++) {
        const { found } = supports(columns[k], domains, carries[k], carries[k + 1]);
        const cuts = [...found].filter(([i, mask]) => (domains[i] & ~mask) !== 0);
        if (!cuts.length) continue;
        // 数字が決まる文字を先に示す
        const [letter, mask] = cuts.find(([, m]) => sizeOf(m) === 1) ?? cuts[0];
        return { column: k, letter, removed: domains[letter] & ~mask };
    }
    return null;
}

// 行き詰まるまで推理する。矛盾すれば false
export function propagate(columns, domains) {
    for (;;) {
        if (!exclude(domains)) return false;
        const step = columnStep(columns, domains);
        if (!step) return true;
        if (step.broken) return false;
        domains[step.letter] &= ~step.removed;
    }
}

/**
 * 今の候補から言える、次の一歩（理由の種類つき）。domains は exclude 済みでなくてよい
 * { rule: 'lead' | 'column' | 'only' | 'trial', letter, removed, column? }。何も言えなければ null
 */
export function nextStep(puzzle, start) {
    const columns = columnsOf(puzzle);
    const domains = start.slice();
    if (!exclude(domains)) return null;
    for (const i of leadsOf(puzzle)) if (domains[i] & 1) return { rule: 'lead', letter: i, removed: 1 };
    const step = columnStep(columns, domains);
    if (step?.broken) return null;
    if (step) return { rule: 'column', ...step };
    if (domains.length === 10) {
        for (let d = 0; d < 10; d++) {
            const holders = domains.map((m, i) => (m & bit(d) ? i : -1)).filter(i => i >= 0);
            if (holders.length === 1 && domains[holders[0]] !== bit(d)) return { rule: 'only', letter: holders[0], removed: domains[holders[0]] & ~bit(d) };
        }
    }
    const order = domains.map((m, i) => i).filter(i => sizeOf(domains[i]) > 1).sort((a, b) => sizeOf(domains[a]) - sizeOf(domains[b]));
    for (const letter of order) {
        for (const d of digitsOf(domains[letter])) {
            const trial = domains.slice();
            trial[letter] = bit(d);
            if (!propagate(columns, trial)) return { rule: 'trial', letter, removed: bit(d) };
        }
    }
    return null;
}

export const startDomains = (puzzle, givens = puzzle.givens) => givens.map(v => (v >= 0 ? bit(v) : ALL));

// 理由つきの推理だけで、全部決まるか
export function solvableByReason(puzzle) {
    const domains = startDomains(puzzle);
    for (let n = 0; n < 200; n++) {
        if (!exclude(domains)) return false;
        if (domains.every(m => sizeOf(m) === 1)) return true;
        const step = nextStep(puzzle, domains);
        if (!step) return false;
        domains[step.letter] &= ~step.removed;
    }
    return false;
}

// ---------- 問題作り ----------

function numbersFor(spec, random) {
    const terms = Array.from({ length: spec.terms }, () => {
        const length = spec.len[0] + randomInt(random, spec.len[1] - spec.len[0] + 1);
        return 10 ** (length - 1) + randomInt(random, 9 * 10 ** (length - 1));
    });
    return [...terms, terms.reduce((a, b) => a + b, 0)].map(String);
}

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed);
    const marks = random() < 0.3;
    for (let attempt = 0; attempt < 600; attempt++) {
        const numbers = numbersFor(spec, random);
        const used = [...new Set(numbers.join(''))].map(Number);
        if (used.length < spec.letters[0] || used.length > spec.letters[1]) continue;
        const glyphs = shuffle((marks ? MARKS : KANA).slice(), random).slice(0, used.length).sort();
        const digits = shuffle(used.slice(), random); // glyphs[i] の数字
        const words = numbers.map(n => [...n].map(c => glyphs[digits.indexOf(Number(c))]).join(''));
        const puzzle = { words, glyphs, givens: glyphs.map(() => -1) };
        const order = shuffle(glyphs.map((_, i) => i), random);
        let given = 0;
        const reveal = () => {
            const i = order[given++];
            puzzle.givens[i] = digits[i];
        };
        while (given < spec.givens[0]) reveal();
        while (countSolutions(puzzle, 2).count > 1 && given < spec.givens[1]) reveal();
        if (countSolutions(puzzle, 2).count !== 1) continue;
        if (!solvableByReason(puzzle)) continue;
        return puzzle;
    }
    // まず起きない。必ず解ける形（文字をほとんど明かす）にする
    const glyphs = ['あ', 'い', 'う'];
    return { words: ['あ', 'い', 'う'], glyphs, givens: [1 + (seed % 3), 4, -1] };
}
