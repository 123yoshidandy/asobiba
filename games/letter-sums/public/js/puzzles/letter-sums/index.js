/**
 * 文字の計算
 * かなや記号で書かれたたし算の筆算を、文字ごとに数字を決めて元に戻す。問題・状態の形は logic.js の先頭
 * 入力：{ type: 'set', letter, value: -1〜9 }（-1 は取り消し）・{ type: 'elim', letter, mask, on }（候補を消す・戻す）
 * 光らせるマス（cells）は、表の「文字の番号 × 10 + 数字」
 */

import { generate, countSolutions, columnsOf, leadsOf, nextStep, exclude, digitsOf, sizeOf, bit, ALL } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const isDigit = (v) => Number.isInteger(v) && v >= -1 && v <= 9;

const validPuzzle = (puzzle) => Array.isArray(puzzle?.glyphs) && puzzle.glyphs.length >= 1 && puzzle.glyphs.length <= 10
    && Array.isArray(puzzle.words) && puzzle.words.length >= 2
    && puzzle.words.every(w => typeof w === 'string' && w && [...w].every(c => puzzle.glyphs.includes(c)))
    && Array.isArray(puzzle.givens) && puzzle.givens.length === puzzle.glyphs.length && puzzle.givens.every(isDigit);

const validState = (puzzle, state) => Array.isArray(state?.values) && Array.isArray(state.elim)
    && state.values.length === puzzle.glyphs.length && state.elim.length === puzzle.glyphs.length
    && state.values.every(isDigit) && state.elim.every(m => Number.isInteger(m) && m >= 0 && m <= ALL);

export const valuesOf = (puzzle, state) => puzzle.givens.map((g, i) => (g >= 0 ? g : state.values[i]));

// まちがいの文字の番号（同じ数字・先頭の 0・合わない位）
export function mistakes(puzzle, values) {
    const bad = new Set();
    values.forEach((v, i) => values.forEach((w, j) => { if (i !== j && v >= 0 && v === w) bad.add(i); }));
    for (const i of leadsOf(puzzle)) if (values[i] === 0) bad.add(i);
    let carry = 0;
    const columns = columnsOf(puzzle);
    for (let k = 0; k < columns.length; k++) {
        const { addends, result } = columns[k];
        const letters = [...addends, result];
        if (letters.some(i => values[i] < 0)) break;
        const sum = addends.reduce((s, i) => s + values[i], carry);
        carry = Math.floor(sum / 10);
        if (sum % 10 !== values[result] || (k === columns.length - 1 && carry)) {
            letters.forEach(i => bad.add(i));
            break;
        }
    }
    return [...bad].sort((a, b) => a - b);
}

const cache = new Map();
function solutionOf(puzzle) {
    const key = `${puzzle.words.join(',')}:${puzzle.givens.join(',')}`;
    if (!cache.has(key)) {
        if (cache.size > 20) cache.delete(cache.keys().next().value);
        cache.set(key, countSolutions(puzzle, 1).solution);
    }
    return cache.get(key);
}

const quote = (puzzle, i) => `「${puzzle.glyphs[i]}」`;

function columnText(puzzle, k) {
    const { addends, result } = columnsOf(puzzle)[k];
    const left = addends.length ? addends.map(i => puzzle.glyphs[i]).join('＋') : '繰り上がり';
    return `右から${k + 1}けた目（${left}＝${puzzle.glyphs[result]}）`;
}

function reason(puzzle, step, rest) {
    const name = quote(puzzle, step.letter);
    const removed = digitsOf(step.removed).join('・');
    const tail = sizeOf(rest) === 1 ? `${name}は ${digitsOf(rest)[0]} に決まります` : `${name}に ${removed} は入りません`;
    if (step.rule === 'lead') return `${name}は数の先頭の文字なので、0 ではありません。${tail}`;
    if (step.rule === 'column') return `${columnText(puzzle, step.column)}は、繰り上がりも考えて合う組を調べると、${tail}`;
    if (step.rule === 'only') return `文字が10種類なので、0〜9 はどれかの文字が使います。${digitsOf(rest)[0]} を使える文字は${name}だけです`;
    return `${name}を ${removed} と仮定して位を順に調べると、合わない所が出ます。${tail}`;
}

const letterSums = {
    id: 'letter-sums',
    name: '文字の計算',
    rules: [
        'かなや記号で書かれた、たし算の筆算です。それぞれの文字は、0〜9 の数字のどれかを表します。',
        '同じ文字は同じ数字、違う文字は違う数字です。2けた以上の数の先頭の文字は、0 ではありません。',
        '全部の文字の数字を決めて、筆算が正しくなれば完成です。右の位から、繰り上がりを考えながら絞ります。灰色の地の数字は、はじめから分かっています。'
    ],
    controls: '下の表で、文字の行と数字の列が交わるマスを押すたびに、✕（消した候補）→ ○（この数字に決める）→ 空き と切り替わります。ほかの文字が使った数字は「・」になります。',
    controlsShort: '表を押すと ✕ → ○ → 空き',
    hintTarget: '次に分かるマス',
    difficulties: { easy: '3けたのたし算（分かっている文字が多い）', normal: '4けたのたし算', hard: '3つの数のたし算' },
    cpuSecondsPerStep: 6,
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, solution } = countSolutions(puzzle, limit);
        return { count, solution: solution ? { values: solution, elim: solution.map(() => 0) } : null };
    },

    initialState: (puzzle) => ({ values: puzzle.givens.slice(), elim: puzzle.givens.map(() => 0) }),

    applyInput(puzzle, state, input) {
        const i = input?.letter;
        if (!Number.isInteger(i) || i < 0 || i >= puzzle.glyphs.length || puzzle.givens[i] >= 0) return state;
        if (input.type === 'set') {
            const { value } = input;
            if (!isDigit(value)) return state;
            const mask = value >= 0 ? state.elim[i] & ~bit(value) : state.elim[i];
            if (state.values[i] === value && mask === state.elim[i]) return state;
            return { values: state.values.map((v, j) => (j === i ? value : v)), elim: state.elim.map((m, j) => (j === i ? mask : m)) };
        }
        if (input.type !== 'elim' || !Number.isInteger(input.mask) || input.mask < 0 || input.mask > ALL) return state;
        const mask = input.on ? state.elim[i] | input.mask : state.elim[i] & ~input.mask;
        const value = input.on && state.values[i] >= 0 && input.mask & bit(state.values[i]) ? -1 : state.values[i];
        if (mask === state.elim[i] && value === state.values[i]) return state;
        return { values: state.values.map((v, j) => (j === i ? value : v)), elim: state.elim.map((m, j) => (j === i ? mask : m)) };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const values = valuesOf(puzzle, state);
        const errors = mistakes(puzzle, values);
        return { solved: !errors.length && values.every(v => v >= 0), errors };
    },

    // 次の一手：まちがいを直す → 候補が1つの文字を決める → 理由のある候補の消し込み
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || letterSums.check(puzzle, state).solved) return null;
        const answer = solutionOf(puzzle);
        if (!answer) return null;
        const values = valuesOf(puzzle, state);
        const wrong = values.findIndex((v, i) => v >= 0 && v !== answer[i]);
        if (wrong >= 0) return { input: { type: 'set', letter: wrong, value: -1 }, cells: [wrong * 10 + values[wrong]], message: `${quote(puzzle, wrong)}の ${values[wrong]} はちがいます。取り消しましょう` };
        const lost = state.elim.findIndex((m, i) => values[i] < 0 && m & bit(answer[i]));
        if (lost >= 0) return { input: { type: 'elim', letter: lost, mask: bit(answer[lost]), on: false }, cells: [lost * 10 + answer[lost]], message: `${quote(puzzle, lost)}の ${answer[lost]} は、消してはいけない候補です。戻しましょう` };
        const domains = values.map((v, i) => (v >= 0 ? bit(v) : ALL & ~state.elim[i]));
        const narrowed = domains.slice();
        exclude(narrowed);
        const set = (letter, value, message) => ({ input: { type: 'set', letter, value }, cells: [letter * 10 + value], message });
        const single = narrowed.findIndex((m, i) => values[i] < 0 && sizeOf(m) === 1);
        if (single >= 0) return set(single, answer[single], `${quote(puzzle, single)}に残る数字は ${answer[single]} だけです`);
        const step = nextStep(puzzle, domains);
        if (step) {
            const rest = narrowed[step.letter] & ~step.removed;
            if (sizeOf(rest) === 1) return set(step.letter, digitsOf(rest)[0], reason(puzzle, step, rest));
            return { input: { type: 'elim', letter: step.letter, mask: step.removed, on: true }, cells: digitsOf(step.removed).map(d => step.letter * 10 + d), message: reason(puzzle, step, rest) };
        }
        const at = values.indexOf(-1);
        return { answerOnly: true, ...set(at, answer[at], `${quote(puzzle, at)}は ${answer[at]} です`) };
    },

    randomInput(puzzle, state, random) {
        const letter = randomInt(random, puzzle.glyphs.length);
        if (random() < 0.5) return { type: 'set', letter, value: randomInt(random, 11) - 1 };
        return { type: 'elim', letter, mask: bit(randomInt(random, 10)), on: random() < 0.8 };
    },

    render
};

export default letterSums;
