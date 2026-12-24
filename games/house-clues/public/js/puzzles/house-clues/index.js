/**
 * 手がかりの家
 * 手がかりの文から、左から並んだ家に、だれが住み、屋根の色や飲み物が何かを決める。問題の形は logic.js の先頭
 * 状態：{ marks: [項目×値×家ごとに 0 空き・1 ×・2 ○] }。番号は (項目*houses + 値)*houses + 家
 * 入力：{ type: 'set', index, value: 0〜2 }
 * 光らせる番号（cells）は、マスの番号と、手がかりは 1000＋番号
 */

import { generate, countSolutions, uniqueStep, clueStep, fullDomains, holds, houseOf, clueText, CATEGORIES, SPECS, TWO_SIDED } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

export const CLUE_BASE = 1000;

const isInt = (v, from, to) => Number.isInteger(v) && v >= from && v <= to;
const isRef = (p, ref) => Array.isArray(ref) && isInt(ref[0], 0, p.cats - 1) && isInt(ref[1], 0, p.houses - 1);

const validPuzzle = (p) => isInt(p?.houses, 2, 4) && isInt(p.cats, 2, CATEGORIES.length) && Array.isArray(p.clues)
    && p.clues.every(c => isRef(p, c?.a) && (TWO_SIDED.includes(c.t) ? isRef(p, c.b) : (c.t === 'pos' ? isInt(c.k, 0, p.houses - 1) : c.t === 'end')));

const sizeOf = (p) => p.cats * p.houses * p.houses;
const validState = (p, s) => Array.isArray(s?.marks) && s.marks.length === sizeOf(p) && s.marks.every(v => isInt(v, 0, 2));

export const indexOf = (p, cat, v, house) => (cat * p.houses + v) * p.houses + house;

// ○ から分かる、値ごとの家（決まっていなければ -1）。残りが1つの項目は、最後の1つも決まる
export function placed(puzzle, marks) {
    const { houses, cats } = puzzle;
    return Array.from({ length: cats }, (_, cat) => {
        const list = Array.from({ length: houses }, (_, v) => {
            const found = Array.from({ length: houses }, (_, h) => h).filter(h => marks[indexOf(puzzle, cat, v, h)] === 2);
            return found.length === 1 ? found[0] : -1;
        });
        const open = list.map((h, v) => (h < 0 ? v : -1)).filter(v => v >= 0);
        const used = new Set(list.filter(h => h >= 0));
        if (open.length === 1 && used.size === houses - 1) list[open[0]] = Array.from({ length: houses }, (_, h) => h).find(h => !used.has(h));
        return list;
    });
}

// まちがい：同じ項目で ○ が重なるマスと、合わない手がかり
export function conflicts(puzzle, marks) {
    const { houses, cats } = puzzle;
    const cells = new Set();
    for (let cat = 0; cat < cats; cat++) {
        const on = [];
        for (let v = 0; v < houses; v++) for (let h = 0; h < houses; h++) if (marks[indexOf(puzzle, cat, v, h)] === 2) on.push([v, h]);
        for (const [v, h] of on) if (on.some(([w, i]) => (w === v) !== (i === h))) cells.add(indexOf(puzzle, cat, v, h));
    }
    const at = placed(puzzle, marks);
    const clues = [];
    puzzle.clues.forEach((clue, i) => {
        const x = at[clue.a[0]][clue.a[1]];
        const y = clue.b ? at[clue.b[0]][clue.b[1]] : 0;
        if (x >= 0 && y >= 0 && !holds(clue, x, y, houses)) clues.push(i);
    });
    return { cells: [...cells], clues };
}

const cache = new Map();
function solutionOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!cache.has(key)) {
        if (cache.size > 20) cache.delete(cache.keys().next().value);
        cache.set(key, countSolutions(puzzle, 1).solution);
    }
    return cache.get(key);
}

// 印から分かる候補（× は外し、○ はその家だけ）
function domainsOf(puzzle, marks) {
    const domains = fullDomains(puzzle);
    for (let cat = 0; cat < puzzle.cats; cat++) {
        for (let v = 0; v < puzzle.houses; v++) {
            for (let h = 0; h < puzzle.houses; h++) {
                const mark = marks[indexOf(puzzle, cat, v, h)];
                if (mark === 1) domains[cat][v] &= ~(1 << h);
                if (mark === 2) domains[cat][v] &= 1 << h;
            }
        }
    }
    return domains;
}

const valueName = (cat, v) => `${CATEGORIES[cat].label}の「${CATEGORIES[cat].values[v]}」`;
const houseName = (h) => `左から${h + 1}軒目`;

const houseClues = {
    id: 'house-clues',
    name: '手がかりの家',
    rules: [
        '左から並んだ家に、1人ずつ住んでいます。手がかりの文から、どの家にだれが住み、屋根の色や飲み物が何かを決めます。',
        '人・屋根の色・飲み物・ペットは、どれも1軒に1つずつで、同じものは2軒にありません。',
        '「すぐ左」は、間に家がなく左どなりのことです。「より左」は、間に家があってもかまいません。「となり同士」は、左右どちらでもかまいません。',
        '全部の家のものを ○ で決めて、手がかりがどれも成り立てば完成です。項目ごとの最後の1つは、書かなくてもかまいません。'
    ],
    controls: '表の名前を押すたびに、×（この家ではない）→ ○（この家に決める）→ 空き と切り替わります。手がかりは、押すと「使った」印が付きます。',
    controlsShort: '押すと × → ○ → 空き',
    hintTarget: '使う手がかりと、次に分かるマス',
    difficulties: { easy: '3軒・人と屋根と飲み物', normal: '4軒・人と屋根と飲み物', hard: '4軒・4項目（ペットも）' },
    cpuSecondsPerStep: 4,
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, solution } = countSolutions(puzzle, limit);
        if (!solution) return { count, solution: null };
        const marks = Array(sizeOf(puzzle)).fill(0);
        solution.forEach((list, cat) => list.forEach((h, v) => { marks[indexOf(puzzle, cat, v, h)] = 2; }));
        return { count, solution: { marks } };
    },

    initialState: (puzzle) => ({ marks: Array(sizeOf(puzzle)).fill(0) }),

    applyInput(puzzle, state, input) {
        const { index, value } = input ?? {};
        if (input?.type !== 'set' || !isInt(index, 0, state.marks.length - 1) || !isInt(value, 0, 2) || state.marks[index] === value) return state;
        return { marks: state.marks.map((m, i) => (i === index ? value : m)) };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const bad = conflicts(puzzle, state.marks);
        const errors = [...bad.cells, ...bad.clues.map(i => CLUE_BASE + i)];
        const solved = !errors.length && placed(puzzle, state.marks).every(list => list.every(h => h >= 0) && new Set(list).size === puzzle.houses);
        return { solved, errors };
    },

    // 次の一手：違う印を直す → 残り1つを ○ にする → 手がかりで消えるマスを示す
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || houseClues.check(puzzle, state).solved) return null;
        const answer = solutionOf(puzzle);
        if (!answer) return null;
        const set = (cat, v, h, value, message, cells = [], extra = {}) => {
            const index = indexOf(puzzle, cat, v, h);
            return { input: { type: 'set', index, value }, cells: [index, ...cells], message, ...extra };
        };
        for (let cat = 0; cat < puzzle.cats; cat++) {
            for (let v = 0; v < puzzle.houses; v++) {
                for (let h = 0; h < puzzle.houses; h++) {
                    const mark = state.marks[indexOf(puzzle, cat, v, h)];
                    if ((mark === 2 && answer[cat][v] !== h) || (mark === 1 && answer[cat][v] === h)) {
                        return set(cat, v, h, 0, `${houseName(h)}の「${CATEGORIES[cat].values[v]}」の印は違います。消しましょう`, [], { answerOnly: true });
                    }
                }
            }
        }
        const domains = domainsOf(puzzle, state.marks);
        const at = placed(puzzle, state.marks);
        const decided = (cat, v) => at[cat][v] >= 0;
        for (let cat = 0; cat < puzzle.cats; cat++) {
            for (let v = 0; v < puzzle.houses; v++) {
                const mask = domains[cat][v];
                if (!decided(cat, v) && mask && !(mask & (mask - 1))) {
                    return set(cat, v, houseOf(mask), 2, `${valueName(cat, v)}が入れる家は、${houseName(houseOf(mask))}だけです`);
                }
            }
        }
        const step = uniqueStep(domains, puzzle.houses) ?? clueStep(puzzle, domains);
        if (step) {
            const { cat, v, mask } = step;
            const lead = step.rule === 'clue' ? `手がかり${step.clue + 1}「${clueText(puzzle.clues[step.clue])}」から、` : '';
            const cells = step.rule === 'clue' ? [CLUE_BASE + step.clue] : [];
            const rest = !(mask & (mask - 1));
            if (step.rule === 'only') return set(cat, v, step.house, 2, `${houseName(step.house)}に入れる${CATEGORIES[cat].label}は「${CATEGORIES[cat].values[v]}」だけです`);
            if (rest) return set(cat, v, houseOf(mask), 2, `${lead}${valueName(cat, v)}は${houseName(houseOf(mask))}に決まります`, cells);
            const h = houseOf(domains[cat][v] & ~mask);
            const why = step.rule === 'taken' ? `${houseName(h)}の${CATEGORIES[cat].label}は決まっているので、` : lead;
            return set(cat, v, h, 1, `${why}${valueName(cat, v)}は${houseName(h)}ではありません`, cells);
        }
        for (let cat = 0; cat < puzzle.cats; cat++) {
            const v = at[cat].indexOf(-1);
            if (v >= 0) return set(cat, v, answer[cat][v], 2, `${houseName(answer[cat][v])}の${CATEGORIES[cat].label}は「${CATEGORIES[cat].values[v]}」です`, [], { answerOnly: true });
        }
        return null;
    },

    randomInput(puzzle, state, random) {
        return { type: 'set', index: randomInt(random, state.marks.length), value: randomInt(random, 3) };
    },

    render
};

export { SPECS };
export default houseClues;
