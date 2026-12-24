/**
 * 手がかりの家のロジック（DOM に触れない）
 * 家は左から 0〜houses-1。項目（人・屋根の色・飲み物・ペット）の値は、どれも1軒に1つずつ
 * 問題：{ houses, cats, clues: [手がかり] }。答えは入れない
 * 手がかり：{ t, a: [項目, 値], b: [項目, 値] } か { t, a, k }
 *   same 同じ家・not ちがう家・left a は b のすぐ左・next となり同士・before a は b より左・pos 左から k+1 番目・end はしの家
 */

import { createRandom } from '../../random.js';

export const CATEGORIES = [
    { label: '人', values: ['ハル', 'ナツ', 'アキ', 'フユ'] },
    { label: '屋根', values: ['赤', '青', '緑', '黄'] },
    { label: '飲物', values: ['お茶', '牛乳', '紅茶', '麦茶'] },
    { label: 'ペット', values: ['猫', '犬', '鳥', '亀'] }
];
export const SPECS = { easy: { houses: 3, cats: 3 }, normal: { houses: 4, cats: 3 }, hard: { houses: 4, cats: 4 } };
export const TWO_SIDED = ['same', 'not', 'left', 'next', 'before'];

const bit = (i) => 1 << i;
const single = (mask) => mask !== 0 && (mask & (mask - 1)) === 0;
export const houseOf = (mask) => 31 - Math.clz32(mask);

// ---- 手がかりの文 ----

const ROOF = [['赤い', '屋根が赤いです', '屋根が赤くありません'], ['青い', '屋根が青いです', '屋根が青くありません'], ['緑の', '屋根が緑です', '屋根が緑ではありません'], ['黄色い', '屋根が黄色です', '屋根が黄色ではありません']];

// 「〜の家」という呼び方
export function noun([cat, v]) {
    const name = CATEGORIES[cat].values[v];
    if (cat === 0) return `${name}の家`;
    if (cat === 1) return `${ROOF[v][0]}屋根の家`;
    if (cat === 2) return `${name}を飲む人の家`;
    return `${name}を飼う人の家`;
}

// 「（ある家）は、〜」に続く言い方
function predicate([cat, v], yes) {
    const name = CATEGORIES[cat].values[v];
    if (cat === 0) return yes ? `には、${name}が住んでいます` : `に住んでいるのは、${name}ではありません`;
    if (cat === 1) return `は、${ROOF[v][yes ? 1 : 2]}`;
    if (cat === 2) return `では、${name}を${yes ? '飲んでいます' : '飲みません'}`;
    return `では、${name}を${yes ? '飼っています' : '飼っていません'}`;
}

export function clueText({ t, a, b, k }) {
    if (t === 'same' || t === 'not') return `${noun(a)}${predicate(b, t === 'same')}。`;
    if (t === 'left') return `${noun(a)}は、${noun(b)}のすぐ左にあります。`;
    if (t === 'next') return `${noun(a)}と${noun(b)}は、となり同士です。`;
    if (t === 'before') return `${noun(a)}は、${noun(b)}より左にあります。`;
    if (t === 'pos') return `${noun(a)}は、左から${k + 1}番目にあります。`;
    return `${noun(a)}は、いちばん左か、いちばん右にあります。`;
}

// 家の番号が決まったときに、手がかりに合うか
export function holds({ t, k }, x, y, houses) {
    if (t === 'same') return x === y;
    if (t === 'not') return x !== y;
    if (t === 'left') return x === y - 1;
    if (t === 'next') return Math.abs(x - y) === 1;
    if (t === 'before') return x < y;
    if (t === 'pos') return x === k;
    return x === 0 || x === houses - 1;
}

// ---- 理由をたどる解き方（作問とヒント） ----

// 手がかり1つから、置ける家（ビット）を絞る。戻り値：[a の新しい候補, b の新しい候補]
export function narrow(clue, da, db, houses) {
    const full = bit(houses) - 1;
    let a = 0;
    let b = 0;
    if (clue.t === 'pos') return [da & bit(clue.k), 0];
    if (clue.t === 'end') return [da & (1 | bit(houses - 1)), 0];
    for (let x = 0; x < houses; x++) {
        if (!(da & bit(x))) continue;
        for (let y = 0; y < houses; y++) {
            if (db & bit(y) && holds(clue, x, y, houses)) {
                a |= bit(x);
                b |= bit(y);
            }
        }
    }
    return [a & full, b & full];
}

// 同じ項目の中の決まり（1軒に1つ）で絞る。絞れた最初の1か所 { cat, v, mask, rule } か null
export function uniqueStep(domains, houses) {
    for (let cat = 0; cat < domains.length; cat++) {
        const list = domains[cat];
        for (let v = 0; v < houses; v++) {
            if (!single(list[v])) continue;
            const other = list.findIndex((m, w) => w !== v && m & list[v]);
            if (other >= 0) return { cat, v: other, mask: list[other] & ~list[v], rule: 'taken', by: v };
        }
        for (let h = 0; h < houses; h++) {
            const able = list.map((m, v) => (m & bit(h) ? v : -1)).filter(v => v >= 0);
            if (able.length === 1 && !single(list[able[0]])) return { cat, v: able[0], mask: bit(h), rule: 'only', house: h };
        }
    }
    return null;
}

// 手がかりで絞れる最初の1か所 { cat, v, mask, rule: 'clue', clue } か null
export function clueStep(puzzle, domains) {
    for (let i = 0; i < puzzle.clues.length; i++) {
        const clue = puzzle.clues[i];
        const da = domains[clue.a[0]][clue.a[1]];
        const db = clue.b ? domains[clue.b[0]][clue.b[1]] : 0;
        const [a, b] = narrow(clue, da, db, puzzle.houses);
        if (a !== da && a) return { cat: clue.a[0], v: clue.a[1], mask: a, rule: 'clue', clue: i };
        if (clue.b && b !== db && b) return { cat: clue.b[0], v: clue.b[1], mask: b, rule: 'clue', clue: i };
    }
    return null;
}

export const fullDomains = (puzzle) => Array.from({ length: puzzle.cats }, () => Array(puzzle.houses).fill(bit(puzzle.houses) - 1));

export function solvableByReason(puzzle) {
    const domains = fullDomains(puzzle);
    for (;;) {
        const step = uniqueStep(domains, puzzle.houses) ?? clueStep(puzzle, domains);
        if (!step) return domains.every(list => list.every(single));
        domains[step.cat][step.v] = step.mask;
    }
}

// ---- 総当たり（答えの数。理由をたどる解き方とは別に確かめる） ----

export function permutations(n) {
    if (n === 1) return [[0]];
    return permutations(n - 1).flatMap(list => Array.from({ length: n }, (_, i) => [...list.slice(0, i), n - 1, ...list.slice(i)]));
}

// 答え（項目ごとの、値 → 家）を limit まで数える
export function countSolutions(puzzle, limit = 2) {
    const perms = permutations(puzzle.houses);
    const chosen = [];
    let count = 0;
    let solution = null;
    const lastCat = (clue) => Math.max(clue.a[0], clue.b ? clue.b[0] : 0);
    const byCat = Array.from({ length: puzzle.cats }, (_, cat) => puzzle.clues.filter(clue => lastCat(clue) === cat));
    const walk = (cat) => {
        if (cat === puzzle.cats) {
            count++;
            solution ??= chosen.map(list => [...list]);
            return;
        }
        for (const perm of perms) {
            chosen[cat] = perm;
            const ok = byCat[cat].every(clue => holds(clue, chosen[clue.a[0]][clue.a[1]], clue.b ? chosen[clue.b[0]][clue.b[1]] : 0, puzzle.houses));
            if (ok) walk(cat + 1);
            if (count >= limit) break;
        }
        chosen.length = cat;
    };
    walk(0);
    return { count, solution };
}

// ---- 作問 ----

export function generate(seed, difficulty = 'normal') {
    const { houses, cats } = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed >>> 0);
    const shuffled = (list) => {
        const out = [...list];
        for (let i = out.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [out[i], out[j]] = [out[j], out[i]];
        }
        return out;
    };
    const solution = Array.from({ length: cats }, () => shuffled(Array.from({ length: houses }, (_, i) => i)));
    const items = solution.flatMap((list, cat) => list.map((house, v) => ({ ref: [cat, v], house })));
    const pool = [];
    for (const a of items) {
        // 場所をそのまま教える手がかりは、むずかしいでは使わない
        if (difficulty !== 'hard') pool.push({ t: 'pos', a: a.ref, k: a.house });
        if (a.house === 0 || a.house === houses - 1) pool.push({ t: 'end', a: a.ref });
        for (const b of items) {
            if (a.ref[0] === b.ref[0] && a.ref[1] === b.ref[1]) continue;
            const sameCat = a.ref[0] === b.ref[0];
            const ordered = a.ref[0] < b.ref[0];
            if (ordered && a.house === b.house) pool.push({ t: 'same', a: a.ref, b: b.ref });
            if (ordered && a.house !== b.house) pool.push({ t: 'not', a: a.ref, b: b.ref });
            if (a.house === b.house - 1) pool.push({ t: 'left', a: a.ref, b: b.ref });
            if (Math.abs(a.house - b.house) === 1 && (ordered || (sameCat && a.ref[1] < b.ref[1]))) pool.push({ t: 'next', a: a.ref, b: b.ref });
            if (a.house < b.house - 1) pool.push({ t: 'before', a: a.ref, b: b.ref });
        }
    }
    // 手がかりの種類がかたよらないように、選びやすさを分ける
    const weight = { same: 1.6, left: 0.3, next: 1, before: difficulty === 'easy' ? 0.6 : 1, not: 0.5, pos: 0.25, end: 0.5 };
    const ordered = pool.map(clue => ({ clue, key: random() ** (1 / weight[clue.t]) })).sort((x, y) => y.key - x.key).map(e => e.clue);
    const clues = [];
    const puzzle = { houses, cats, clues };
    const domains = () => {
        const d = fullDomains(puzzle);
        for (;;) {
            const step = uniqueStep(d, houses) ?? clueStep(puzzle, d);
            if (!step) return d;
            d[step.cat][step.v] = step.mask;
        }
    };
    for (const clue of ordered) {
        const before = domains();
        // すでに分かっていることしか言わない手がかりは、入れない
        const da = before[clue.a[0]][clue.a[1]];
        const db = clue.b ? before[clue.b[0]][clue.b[1]] : 0;
        const [a, b] = narrow(clue, da, db, houses);
        if (a === da && (!clue.b || b === db)) continue;
        clues.push(clue);
        if (solvableByReason(puzzle)) break;
    }
    // なくても解ける手がかりを外す
    for (let i = clues.length - 1; i >= 0; i--) {
        const [removed] = clues.splice(i, 1);
        if (!solvableByReason(puzzle)) clues.splice(i, 0, removed);
    }
    return { houses, cats, clues: shuffled(clues) };
}
