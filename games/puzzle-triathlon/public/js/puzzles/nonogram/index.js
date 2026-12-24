// games/nonogram からコピーしたファイル。ここでは直さず、games/nonogram で直してから同期する
/**
 * お絵かきロジック（ノノグラム）
 * 問題・状態・入力の形は logic.js の先頭。行の解き方だけで全部決まる問題だけを作るので、解は1つで、ヒントは行か列1本ずつの理屈になる
 * ヒントは、盤全体の行と列から、わかりやすい理由で決まるものを先に選ぶ（reasonsOf の並びの順）
 * ヒントの cells（光らせるもの）は、決まるマスの番号と、根拠の { k: 'basis', i: マス }・{ k: 'row' | 'col', i: 行か列, n: 何番目の数字（省けば全部） }
 */

import { generate, countSolutions, linesOf, solveLine, propagate, runsOf, FILLED, CROSS, EMPTY, SIZES,
    COLOR_SEED, HIDDEN_SEED, matchesClue, solveColorLine, propagateColor, countColorSolutions, colorRunsOf, blankDomains, maskOfValue, colorOfValue, valueOfColor, MOSAIC_SEED } from './logic.js';
import { generateMosaic, countMosaicSolutions, aroundCells, singleStep, pairStep, solveGrid } from './mosaic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const lineName = (line) => (line.kind === 'row' ? `上から${line.index + 1}行目` : `左から${line.index + 1}列目`);

// 答え（-1・0・1 の盤面）。ヒントで何度も使うので、問題ごとに覚えておく
const solutionCache = new Map();
function solutionGrid(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        const grid = new Array(puzzle.width * puzzle.height).fill(-1);
        propagate(puzzle, grid);
        if (grid.includes(-1)) grid.splice(0, grid.length, ...countSolutions(puzzle, 1).grid);
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        solutionCache.set(key, grid);
    }
    return solutionCache.get(key);
}

// 行の中の、× で区切られた1区間（i を含む）の [始まり, 終わりの次]
function segmentOf(known, i) {
    let from = i;
    let to = i + 1;
    while (from > 0 && known[from - 1] !== 0) from--;
    while (to < known.length && known[to] !== 0) to++;
    return [from, to];
}

// 塗ったマスが続く所 [始まり, 終わりの次] の一覧
function filledRuns(known) {
    const runs = [];
    for (let i = 0; i < known.length; i++) {
        if (known[i] !== 1) continue;
        const from = i;
        while (known[i + 1] === 1) i++;
        runs.push([from, i + 1]);
    }
    return runs;
}

const range = (from, to) => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
// 数字の並びを画面の表記にする（かくれた数字は ？）
const shown = (clue) => clue.map(n => n || '？').join(' ');

const unique = (list) => [...new Set(list)].sort((a, b) => a - b);
const quoted = (list) => list.map(x => `「${x}」`).join('');

// 理由の種類（わかりやすい順）。どれも、1本の行か列について { value（1 塗る・0 ×）, at（行の中の位置）, basis, numbers, text } を返す。なければ null
// info：{ clue, known, next（solveLine の結果）, starts, row（行なら true） }
const REASONS = [
    // 数字が 0
    ({ clue, known }) => clue.length ? null : { value: 0, at: range(0, known.length).filter(i => known[i] === -1), text: 'の数字は0です。ぜんぶ×です' },
    // 塗り終わっている
    ({ clue, known }) => {
        const filled = known.filter(v => v === 1).length;
        if (filled !== clue.reduce((a, b) => a + b, 0)) return null;
        return { value: 0, at: range(0, known.length).filter(i => known[i] === -1), basis: range(0, known.length).filter(i => known[i] === 1), text: `は「${clue.join(' ')}」を塗り終わりました。残りは×です` };
    },
    // 間を1マスずつあけると、ちょうど埋まる
    ({ clue, known, next }) => {
        if (clue.reduce((a, b) => a + b, clue.length - 1) !== known.length) return null;
        const at = range(0, known.length).filter(i => known[i] === -1 && next[i] === 1);
        return { value: 1, at, text: `の「${clue.join(' ')}」は、間を1マスずつあけるとちょうど${known.length}マスです。置き方は1通りです` };
    },
    // 左（上）に詰めても右（下）に詰めても重なるマス
    ({ clue, known, starts, row }) => {
        const at = [];
        const numbers = [];
        const basis = [];
        clue.forEach((length, j) => {
            const first = starts[j][0];
            const last = starts[j][starts[j].length - 1];
            const found = range(last, first + length).filter(i => known[i] === -1);
            if (!found.length) return;
            at.push(...found);
            numbers.push(j);
            basis.push(...range(Math.max(0, first - 1), Math.min(known.length, last + length + 1)).filter(i => known[i] !== -1));
        });
        const [head, tail] = row ? ['左', '右'] : ['上', '下'];
        const which = numbers.length > 2 ? 'の光る数字は、それぞれ' : `の${quoted(numbers.map(j => clue[j]))}は${numbers.length > 1 ? '、それぞれ' : ''}`;
        return { value: 1, at: unique(at), basis: unique(basis), numbers, text: `${which}、置ける範囲で${head}に詰めても${tail}に詰めても光るマスを通ります` };
    },
    // 塗ったマスに入る数字は、どれを置いてもここを通る
    ({ clue, known, starts }) => {
        for (const [from, to] of filledRuns(known)) {
            let common = null;
            const numbers = [];
            clue.forEach((length, j) => {
                for (const s of starts[j]) {
                    if (s > from || s + length < to) continue;
                    const cells = range(s, s + length);
                    common = common ? common.filter(i => cells.includes(i)) : cells;
                    if (!numbers.includes(j)) numbers.push(j);
                }
            });
            const at = (common ?? []).filter(i => known[i] === -1);
            if (!at.length) continue;
            const lengths = unique(numbers.map(j => clue[j]));
            const which = lengths.length === 1 ? `は${quoted(lengths)}の一部です。どう置いても` : `に入るのは${quoted(lengths)}のどれかです。どれを置いても`;
            const [a, b] = segmentOf(known, from);
            return { value: 1, at, basis: range(Math.max(0, a - 1), Math.min(known.length, b + 1)).filter(i => known[i] !== -1), numbers, text: `の塗った所${which}光るマスを通ります` };
        }
        return null;
    },
    // 塗った所がもう伸びない：両どなりは ×
    ({ clue, known, starts }) => {
        for (const [from, to] of filledRuns(known)) {
            const covering = clue.map((length, j) => j).filter(j => starts[j].some(s => s <= from && s + clue[j] >= to));
            if (!covering.length || covering.some(j => clue[j] !== to - from)) continue;
            const at = [from - 1, to].filter(i => known[i] === -1);
            if (at.length) return { value: 0, at, basis: range(from, to), numbers: covering, text: `の塗った${to - from}マスは「${to - from}」で、これ以上伸びません。となりは×です` };
        }
        return null;
    },
    // どの数字も届かない
    ({ clue, known, next, starts }) => {
        const covered = (i) => clue.some((length, j) => starts[j].some(s => s <= i && i < s + length));
        const open = range(0, known.length).filter(i => known[i] === -1 && !covered(i));
        if (!open.length) return null;
        // × にはさまれたすき間が、どの数字より狭い所は、それを先に示す
        for (const i of open) {
            const [from, to] = segmentOf(known, i);
            const size = to - from;
            if (size < Math.min(...clue) && range(from, to).every(x => known[x] === -1)) {
                return { value: 0, at: range(from, to), basis: [from - 1, to].filter(x => x >= 0 && x < known.length), text: `の「${clue.join(' ')}」は、${size}マスのすき間には入りません。ここは×です` };
            }
        }
        return { value: 0, at: open.filter(i => next[i] === 0), basis: range(0, known.length).filter(i => known[i] !== -1), text: `の「${clue.join(' ')}」は、どこに置いても光るマスに届きません。×です` };
    },
    // 上のどれでもない：置き方をすべて比べる
    ({ clue, known, next }) => {
        for (const value of [1, 0]) {
            const at = range(0, known.length).filter(i => known[i] === -1 && next[i] === value);
            if (at.length) return { value, at, basis: range(0, known.length).filter(i => known[i] !== -1), text: `の「${clue.join(' ')}」を今の印に合わせて置くと、どの置き方でも光るマスは${value ? '塗ります' : '塗りません'}` };
        }
        return null;
    }
];

// かくれた数字のある行・列の理由
const HIDDEN_REASONS = [
    // 塊の数がそろい、どれも両側が × か端：残りは ×
    ({ clue, known }) => {
        const runs = filledRuns(known);
        const closed = runs.every(([from, to]) => (from === 0 || known[from - 1] === 0) && (to === known.length || known[to] === 0));
        if (!closed || !matchesClue(runs.map(([from, to]) => to - from), clue)) return null;
        return { value: 0, at: range(0, known.length).filter(i => known[i] === -1), basis: range(0, known.length).filter(i => known[i] !== -1), text: `は、「${shown(clue)}」の${clue.length}つの塊がそろいました。？が何でも塊は増えないので、残りは×です` };
    },
    // 置き方をすべて比べる
    ({ clue, known, next }) => {
        for (const value of [1, 0]) {
            const at = range(0, known.length).filter(i => known[i] === -1 && next[i] === value);
            if (at.length) return { value, at, basis: range(0, known.length).filter(i => known[i] !== -1), text: `の「${shown(clue)}」は、？（1以上の何か）にどの長さを入れて置いても、光るマスは${value ? '塗ります' : '塗りません'}` };
        }
        return null;
    }
];

// 問題で使える値（白黒は 0・1・2、色つきは色の分が増える）
const valuesOf = (puzzle) => [EMPTY, FILLED, CROSS, ...Array.from({ length: (puzzle.colors ?? 1) - 1 }, (_, i) => valueOfColor(i + 2))];

const validState = (puzzle, state) => Array.isArray(state?.cells) && state.cells.length === puzzle.width * puzzle.height
    && state.cells.every(v => valuesOf(puzzle).includes(v));

// ---------- モザイク絵 ----------

// 数字が合うか。errors は、もう合わせられない数字のマス
function checkMosaic(puzzle, state) {
    const cells = aroundCells(puzzle.width, puzzle.height);
    const errors = [];
    let solved = true;
    puzzle.around.forEach((clue, i) => {
        if (clue === null) return;
        const filled = cells[i].filter(c => state.cells[c] === FILLED).length;
        const open = cells[i].filter(c => state.cells[c] === EMPTY).length;
        if (filled !== clue) solved = false;
        if (filled > clue || filled + open < clue) errors.push({ kind: 'clue', index: i });
    });
    return { solved, errors };
}

const cellName = (puzzle, i) => `上から${Math.floor(i / puzzle.width) + 1}行目・左から${(i % puzzle.width) + 1}列目`;

// 答えは問題ごとに覚える（CPU はヒントを当て続けるので、毎回解き直さない）
const mosaicAnswers = new WeakMap();
function mosaicAnswer(puzzle) {
    if (!mosaicAnswers.has(puzzle)) mosaicAnswers.set(puzzle, solveGrid(puzzle));
    return mosaicAnswers.get(puzzle);
}

// まちがった印を消す → 数字1つから決まるマス（多いもの） → 2つの数字の重なりから決まるマス、の順
function hintMosaic(puzzle, state) {
    const answer = mosaicAnswer(puzzle);
    const wrong = [];
    state.cells.forEach((value, cell) => {
        if ((value === FILLED && answer[cell] !== 1) || (value === CROSS && answer[cell] === 1)) wrong.push(cell);
    });
    if (wrong.length) return { input: { cells: wrong, value: EMPTY }, cells: wrong, message: 'まちがった印があります。消しましょう' };
    const known = state.cells.map(v => (v === FILLED ? 1 : v === CROSS ? 0 : -1));
    const result = (step, cells, value, message) => ({
        input: { cells, value: value ? FILLED : CROSS },
        cells: [...cells, ...[step.clue, step.other].filter(i => i !== undefined && !cells.includes(i)).map(i => ({ k: 'basis', i }))],
        message
    });
    let best = null;
    for (let i = 0; i < known.length; i++) {
        const step = singleStep(puzzle, known, i);
        if (step && (!best || step.fill.length + step.empty.length > best.fill.length + best.empty.length)) best = step;
    }
    if (best) {
        const clue = puzzle.around[best.clue];
        const at = `${cellName(puzzle, best.clue)}の ${clue} `;
        return best.fill.length
            ? result(best, best.fill, 1, `${at}は、周り（このマスも数える）の空きを全部塗ると数が合います`)
            : result(best, best.empty, 0, `${at}は、周り（このマスも数える）の塗りがそろいました。残りは×です`);
    }
    for (let i = 0; i < known.length; i++) {
        const step = pairStep(puzzle, known, i);
        if (!step) continue;
        const both = `${cellName(puzzle, step.clue)}の ${puzzle.around[step.clue]} と、近くの ${puzzle.around[step.other]} の重なりを比べると`;
        return step.fill.length
            ? result(step, step.fill, 1, `${both}、光るマスは塗ります`)
            : result(step, step.empty, 0, `${both}、光るマスは×です`);
    }
    return null;
}

// ---------- 色つき ----------

export const COLOR_NAMES = ['', '丸の色', '四角の色', 'ひし形の色', '三角の色'];

function checkColor(puzzle, state) {
    const errors = [];
    let solved = true;
    for (const line of linesOf(puzzle)) {
        const values = line.cells.map(cell => state.cells[cell]);
        const runs = colorRunsOf(values.map(colorOfValue));
        if (runs.length !== line.clue.length || runs.some(([length, color], i) => length !== line.clue[i] || color !== line.colors[i])) solved = false;
        if (!solveColorLine(line.clue, line.colors, values.map(v => maskOfValue(v, puzzle.colors)))) errors.push({ kind: line.kind, index: line.index });
    }
    return { solved, errors };
}

// まちがった印を消す → 今の印から1本で決まる行・列 → 行と列の候補を合わせて決まるマス、の順
function hintColor(puzzle, state) {
    const work = blankDomains(puzzle);
    propagateColor(puzzle, work);
    const answer = work.map(mask => Math.log2(mask));
    const wrong = [];
    state.cells.forEach((value, cell) => {
        if ((value === CROSS && answer[cell]) || (value !== CROSS && value !== EMPTY && colorOfValue(value) !== answer[cell])) wrong.push(cell);
    });
    if (wrong.length) return { input: { cells: wrong, value: EMPTY }, cells: wrong, message: 'まちがった印があります。消しましょう' };

    const marked = state.cells.map(v => maskOfValue(v, puzzle.colors));
    const result = (line, cells, mask, message) => {
        const color = Math.log2(mask);
        const basis = line.cells.filter(i => state.cells[i] !== EMPTY).map(i => ({ k: 'basis', i }));
        const to = color ? `${COLOR_NAMES[color]}です` : '×です';
        return { input: { cells, value: color ? valueOfColor(color) : CROSS }, cells: [...cells, { k: line.kind, i: line.index }, ...basis], message: `${lineName(line)}${message}${to}` };
    };
    // 今の印だけで、1本の行か列から決まるもののうち、マスの多いもの
    let best = null;
    for (const line of linesOf(puzzle)) {
        const next = solveColorLine(line.clue, line.colors, line.cells.map(cell => marked[cell]));
        if (!next) continue;
        for (let color = 0; color <= puzzle.colors; color++) {
            const cells = line.cells.filter((cell, i) => state.cells[cell] === EMPTY && next[i] === 1 << color);
            if (cells.length && (!best || cells.length > best.cells.length)) best = { line, cells, mask: 1 << color };
        }
    }
    if (best) return result(best.line, best.cells, best.mask, 'の置き方を比べると、光るマスは');
    let found = null;
    propagateColor(puzzle, marked, (line, cell, mask) => {
        if (state.cells[cell] !== EMPTY) return false;
        found = result(line, [cell], mask, 'と、交わる列や行の色を合わせると、光るマスは');
        return true;
    });
    return found;
}

const nonogram = {
    id: 'nonogram',
    name: 'お絵かきロジック',
    coop: true,
    // 絵の種類（盤の種類）。色つきはシードを COLOR_SEED 以上、かくれ数字は HIDDEN_SEED 以上にする
    variants: {
        label: '絵',
        options: [{ id: 'mono', label: '白黒' }, { id: 'color', label: 'カラー' }, { id: 'hidden', label: 'かくれ数字' }, { id: 'mosaic', label: 'モザイク' }],
        seed: (id, seed) => (id === 'color' ? COLOR_SEED + seed : id === 'hidden' ? HIDDEN_SEED + seed : id === 'mosaic' ? MOSAIC_SEED + seed : seed),
        of: (seed) => (seed >= MOSAIC_SEED ? 'mosaic' : seed >= HIDDEN_SEED ? 'hidden' : seed >= COLOR_SEED ? 'color' : 'mono')
    },
    rules: [
        '数字をたよりにマスを塗って、絵を完成させるパズルです。盤面の外の数字は、その行・列に続けて塗るマスの数です。行は左から、列は上から、数字の順に並びます。「3 1」なら、3マス続けて塗り、1マス以上あけて1マス塗ります。',
        '塗らないとわかったマスには × を付けておけます。',
        '「カラー」は色つきの絵です（やさしい2色・ふつう3色・むずかしい4色）。色は、丸・四角・ひし形・三角の印でも見分けられ、数字の欄は色ごとに形が違います。同じ色の塊どうしは1マス以上あけますが、違う色どうしは間をあけずに続くことがあります。塗る色は盤の下で選びます。',
        '「かくれ数字」は、数字の一部が「？」になった白黒の絵です。？にも1マス以上の塊が1つ入りますが、長さはわかりません。ほかの行や列と合わせて決めます。',
        '「モザイク」は、数字が盤のマスの中にあります。数字は、そのマスと周りの8マス（ななめも。盤の外は数えない）のうち、塗るマスの数です。数字のあるマスを塗るかどうかも、同じように考えます。'
    ],
    controls: '下の「塗る」「×」で付けるものを選び、マスを押すかなぞります。同じ印のマスを押すと消えます。',
    controlsShort: '下で「塗る」「×」を選び、なぞる',
    difficulties: { easy: `${SIZES.easy}×${SIZES.easy}`, normal: `${SIZES.normal}×${SIZES.normal}`, hard: `${SIZES.hard}×${SIZES.hard}` },
    // CPU が1手（ヒント1つ分：行か列1本の理屈）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 3,
    // 遊び方の図（examples.js）
    examples,

    generate: (seed, difficulty) => (seed >= MOSAIC_SEED ? generateMosaic(seed, difficulty) : generate(seed, difficulty)),

    solve(puzzle, limit = 2) {
        if (puzzle.around) {
            const found = countMosaicSolutions(puzzle, limit);
            return { count: found.count, solution: found.grid ? { cells: found.grid.map(v => (v === 1 ? FILLED : CROSS)) } : null };
        }
        if (puzzle.colors) {
            const found = countColorSolutions(puzzle, limit);
            return { count: found.count, solution: found.grid ? { cells: found.grid.map(c => (c ? valueOfColor(c) : CROSS)) } : null };
        }
        const { count, grid } = countSolutions(puzzle, limit);
        return { count, solution: grid ? { cells: grid.map(v => (v === 1 ? FILLED : CROSS)) } : null };
    },

    initialState: (puzzle) => ({ cells: new Array(puzzle.width * puzzle.height).fill(EMPTY) }),

    applyInput(puzzle, state, input) {
        const size = puzzle.width * puzzle.height;
        if (!input || !Array.isArray(input.cells) || !valuesOf(puzzle).includes(input.value)) return state;
        if (!input.cells.every(cell => Number.isInteger(cell) && cell >= 0 && cell < size)) return state;
        if (input.cells.every(cell => state.cells[cell] === input.value)) return state;
        const cells = state.cells.slice();
        input.cells.forEach(cell => { cells[cell] = input.value; });
        return { cells };
    },

    // 解けたか（塗ったマスが、どの行・列の数字とも合うか）と、数字に合わなくなった行・列
    check(puzzle, state) {
        if (!validState(puzzle, state)) return { solved: false, errors: [] };
        if (puzzle.around) return checkMosaic(puzzle, state);
        if (puzzle.colors) return checkColor(puzzle, state);
        const errors = [];
        let solved = true;
        for (const line of linesOf(puzzle)) {
            const values = line.cells.map(cell => state.cells[cell]);
            const runs = runsOf(values.map(v => (v === FILLED ? 1 : 0)));
            if (!matchesClue(runs, line.clue)) solved = false;
            const known = values.map(v => (v === FILLED ? 1 : v === CROSS ? 0 : -1));
            if (!solveLine(line.clue, known)) errors.push({ kind: line.kind, index: line.index });
        }
        return { solved, errors };
    },

    // 次の一手：まちがった印があれば消す。なければ、今の印から数字だけで決まるマスがある行・列を1本選ぶ
    hint(puzzle, state) {
        if (!validState(puzzle, state) || nonogram.check(puzzle, state).solved) return null;
        if (puzzle.around) return hintMosaic(puzzle, state);
        if (puzzle.colors) return hintColor(puzzle, state);
        const answer = solutionGrid(puzzle);
        const wrong = [];
        state.cells.forEach((value, cell) => {
            if ((value === FILLED && answer[cell] !== 1) || (value === CROSS && answer[cell] === 1)) wrong.push(cell);
        });
        if (wrong.length) return { input: { cells: wrong, value: EMPTY }, cells: wrong, message: 'まちがった印があります。消しましょう' };

        const lines = linesOf(puzzle).map(line => {
            const known = line.cells.map(cell => (state.cells[cell] === FILLED ? 1 : state.cells[cell] === CROSS ? 0 : -1));
            const starts = line.clue.map(() => []);
            const next = solveLine(line.clue, known, starts);
            return { line, known, next, starts, clue: line.clue, row: line.kind === 'row' };
        }).filter(info => info.next.some((v, i) => v !== info.known[i]));
        // かくれた数字のない行・列を先に（長さを使う理由はそのまま使える）。なければ、？のある行・列
        const isHidden = (info) => info.clue.includes(0);
        const steps = [
            ...REASONS.map(reason => ({ reason, list: lines.filter(info => !isHidden(info)) })),
            ...HIDDEN_REASONS.map(reason => ({ reason, list: lines.filter(isHidden) }))
        ];
        for (const { reason, list } of steps) {
            for (const info of list) {
                const found = reason(info);
                if (!found?.at.length) continue;
                const { line } = info;
                const cells = found.at.map(i => line.cells[i]);
                const marks = found.numbers ? found.numbers.map(n => ({ k: line.kind, i: line.index, n })) : [{ k: line.kind, i: line.index }];
                const basis = (found.basis ?? []).map(i => ({ k: 'basis', i: line.cells[i] }));
                return { input: { cells, value: found.value ? FILLED : CROSS }, cells: [...cells, ...marks, ...basis], message: `${lineName(line)}${found.text}` };
            }
        }
        return null;
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const values = valuesOf(puzzle);
        return { cells: [randomInt(random, puzzle.width * puzzle.height)], value: values[randomInt(random, values.length)] };
    },

    render
};

export default nonogram;
