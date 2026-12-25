// games/sudoku からコピーしたファイル。ここでは直さず、games/sudoku で直してから同期する
/**
 * 数独
 * 問題・状態・入力の形は logic.js の先頭。理屈だけで解ける問題だけを作るので、解は1つで、ヒントも理屈で決まるマスを示せる
 * やさしいは 6×6（2×3 のブロック）、ふつうとむずかしいは 9×9
 * 対角線・ジグソー・大小・矢印・温度計・桂馬・サンドイッチ・非連続・ハイパー・XV・クロプキ・偶奇の盤は、シードで決まる（logic.js の variantSeed。画面と部屋の設定の欄は variants）
 */

import { generate, countSolutions, geometry, filledGrid, variantSeed, variantOfSeed, candidatesOf, findPlacement, findHidden, nextElimination, applyStep, digitsOf, bitCount, restrict, hasExtra, extraClashes, layoutOf, LINKED, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

// 答え（数字の盤）。ヒントで何度も使うので、問題ごとに覚えておく
const solutionCache = new Map();
function solutionGrid(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        solutionCache.set(key, countSolutions(puzzle, 1).grid);
    }
    return solutionCache.get(key);
}

const cellCount = (puzzle) => (puzzle.boards ? layoutOf(puzzle.boards).cells.length : puzzle.size * puzzle.size);
const validPuzzle = (puzzle) => Number.isInteger(puzzle?.size) && Array.isArray(puzzle.givens)
    && (!LINKED[puzzle.variant] || Array.isArray(puzzle.boards)) && puzzle.givens.length === cellCount(puzzle)
    && (puzzle.variant !== 'jigsaw' || (Array.isArray(puzzle.regions) && puzzle.regions.length === puzzle.givens.length))
    && (puzzle.variant !== 'greater' || Array.isArray(puzzle.signs))
    && (puzzle.variant !== 'arrow' || Array.isArray(puzzle.arrows))
    && (puzzle.variant !== 'thermo' || Array.isArray(puzzle.thermos))
    && (puzzle.variant !== 'xv' || Array.isArray(puzzle.xv))
    && (puzzle.variant !== 'kropki' || Array.isArray(puzzle.dots))
    && (puzzle.variant !== 'parity' || (Array.isArray(puzzle.parity) && puzzle.parity.length === puzzle.givens.length))
    && (puzzle.variant !== 'sandwich' || [puzzle.sandwich?.rows, puzzle.sandwich?.cols].every(list => Array.isArray(list) && list.length === puzzle.size));
const validState = (puzzle, state) => {
    const n = puzzle.givens.length;
    return Array.isArray(state?.values) && state.values.length === n && Array.isArray(state.notes) && state.notes.length === n
        && state.values.every(v => Number.isInteger(v) && v >= 0 && v <= puzzle.size)
        && state.notes.every(v => Number.isInteger(v) && v >= 0);
};

// つながった盤では、どの盤の話かを先に言う
const boardName = (puzzle, board) => (puzzle.boards ? `${LINKED[puzzle.variant].names[board]}の` : '');
const cellName = (puzzle, cell) => {
    let board = 0;
    let at = cell;
    if (puzzle.boards) {
        const views = layoutOf(puzzle.boards).boards;
        board = views.findIndex(view => view.includes(cell));
        at = views[board].indexOf(cell);
    }
    return `${boardName(puzzle, board)}上から${Math.floor(at / puzzle.size) + 1}行目・左から${(at % puzzle.size) + 1}列目`;
};
const unitName = (puzzle, unit) => (unit.kind === 'row' ? `${boardName(puzzle, unit.board)}上から${unit.index + 1}行目` : unit.kind === 'col' ? `${boardName(puzzle, unit.board)}左から${unit.index + 1}列目`
    : unit.kind === 'window' ? `${['左上', '右上', '左下', '右下'][unit.index]}の色の枠`
    : unit.kind === 'diag' ? `${unit.index ? '右上から左下' : '左上から右下'}の対角線` : puzzle.variant === 'jigsaw' ? 'この組' : puzzle.boards ? `${boardName(puzzle, unit.board)}このブロック` : 'このブロック');
const blockName = (puzzle) => (puzzle.variant === 'jigsaw' ? '組' : puzzle.variant === 'diagonal' ? 'ブロック・対角線' : puzzle.variant === 'hyper' ? 'ブロック・色の枠' : puzzle.variant === 'knight' ? 'ブロック・桂馬の位置' : 'ブロック');
const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;

// 人が見つけやすい順：ブロックの「ここだけ」→ 行・列の「ここだけ」→ マスに入る数字が1つだけ
const easiest = (geo, grid, cand) => findHidden(geo, grid, cand) ?? findPlacement(geo, grid, cand);

// しぼり方の根拠のブロックは、数字の入るマスのブロックとは限らないので、場所で呼ぶ
const placeName = (puzzle, unit) => {
    if (unit.kind !== 'box') return unitName(puzzle, unit);
    // 形の違う組は、組の中の左上のマスで呼ぶ
    if (puzzle.variant === 'jigsaw') return `${cellName(puzzle, unit.cells[0])}をふくむ組`;
    const perRow = puzzle.size / puzzle.boxWidth;
    const rows = puzzle.size / puzzle.boxHeight;
    const at = puzzle.boards ? unit.local : unit.index;
    const row = (rows === 2 ? ['上', '下'] : ['上', '中', '下'])[Math.floor(at / perRow)];
    const col = (perRow === 2 ? ['左', '右'] : ['左', '中央', '右'])[at % perRow];
    return `${boardName(puzzle, unit.board)}${row}段の${col}のブロック`;
};

// ヒントで、決まりのどれを使ったかの呼び名
const extraMark = (puzzle) => (puzzle.signs ? '大小の印' : puzzle.thermos ? '温度計' : puzzle.arrows ? '矢印の合計' : puzzle.sandwich ? '盤の外の合計' : puzzle.xv ? 'V と X の印（印のない所も）' : puzzle.dots ? '白丸と黒丸（丸のない所も）' : puzzle.parity ? '丸（奇数）と四角（偶数）の印' : 'となりに1つ違いを置けない決まり');

// 決まりを足した盤のヒント：印（矢印・外の数字）でしぼると決まるマス
function extraStep(puzzle, geo, grid) {
    const cand = candidatesOf(geo, grid);
    let narrowedMore = false;
    for (;;) {
        restrict(puzzle, geo, grid, cand);
        const found = easiest(geo, grid, cand);
        if (found) return { ...found, narrowedMore };
        if (!nextElimination(geo, grid, cand)) return null;
        narrowedMore = true;
    }
}

// 1つのしぼり方の文（根拠のマスは、盤で薄く光る）
function stepText(puzzle, step) {
    const from = placeName(puzzle, step.unit);
    if (step.kind === 'pair') {
        const [a, b] = digitsOf(step.mask);
        return `${from}の2マスは ${a} と ${b} しか入らないので、ほかのマスから ${a} と ${b} が消えます`;
    }
    const into = placeName(puzzle, step.into);
    return `${from}の ${step.digit} は${into}にしか入らないので、${into}のほかのマスから消えます`;
}

// 候補をしぼって決まるマス：{ cell, value, how, steps（要るしぼり方だけ） }（なければ null）
function narrowed(puzzle, geo, grid) {
    const cand = candidatesOf(geo, grid);
    const steps = [];
    let found = null;
    while (!found) {
        const step = nextElimination(geo, grid, cand);
        if (!step) return null;
        steps.push(step);
        found = easiest(geo, grid, cand);
    }
    // このマスが決まるのに要らないしぼり方を、外していく
    const holds = (list) => {
        const left = candidatesOf(geo, grid);
        const applied = [];
        for (const step of list) {
            const done = applyStep(geo, grid, left, step);
            if (done) applied.push({ ...step, ...done });
        }
        if (!(left[found.cell] & (1 << found.value))) return null;
        if (bitCount(left[found.cell]) === 1) return { steps: applied, how: `入る数字が ${found.value} だけ` };
        const unit = geo.units.find(u => u.cells.includes(found.cell) && u.cells.filter(c => !grid[c] && (left[c] & (1 << found.value))).length === 1);
        return unit ? { steps: applied, how: `${unitName(puzzle, unit)}で ${found.value} が入るのはここだけ` } : null;
    };
    let needed = steps;
    for (let i = needed.length - 1; i >= 0; i--) {
        const without = needed.filter((_, k) => k !== i);
        if (holds(without)) needed = without;
    }
    return { cell: found.cell, value: found.value, ...holds(needed) };
}

const sudoku = {
    id: 'sudoku',
    name: '数独',
    coop: true,
    rules: [
        'あいているマスに数字を入れましょう。9×9 なら 1〜9、6×6 なら 1〜6 を使います。',
        'どの行（よこ）・列（たて）・太線で囲んだブロックにも、同じ数字が1つずつ入ります。',
        'タイトル画面の「盤」で選べます。対角線：色の付いた2本の対角線にも、同じ数字が1つずつ入ります。ジグソー：ブロックの代わりに、太線で囲んだ形の違う組（9×9 は9マス、6×6 は6マス）に1つずつ入ります。',
        '大小：ブロックの中のとなり合うマスの間に、大小の印があります。印の開いている側が大きい数字、とがっている側が小さい数字です。',
        '矢印：丸のあるマスの数字は、そこから伸びる矢印が通るマスの数字を全部足した数です。矢印の中で同じ数字があっても、行・列・ブロックが違えばかまいません。',
        '温度計：盤に描かれた温度計は、丸い根元から先へ進むほど数字が大きくなります（続く数字でなくてもかまいません）。',
        '桂馬：行・列・ブロックに加えて、将棋の桂馬やチェスのナイトのように「2マス進んで横に1マス」離れた2マス（8方向のどれでも）にも、同じ数字は入りません。',
        'サンドイッチ（盤の欄では「はさみ和」）：盤の左と上の数字は、その行・列で 1 と 9（6×6 は 1 と 6）の間にはさまれた数字を全部足した数です。1 と 9 がとなり合うときは 0 です。',
        '非連続：行・列・ブロックに加えて、たて・よこにとなり合うマスに、1つ違いの数字（3 と 4 など）は置けません（ななめはかまいません）。',
        'ハイパー：行・列・ブロックに加えて、色の付いた4つの 3×3 の枠にも、1〜9 が1つずつ入ります（この盤は、やさしいでも 9×9 です）。',
        'XV：たて・よこにとなり合う2マスの合計が 5 なら間に V、10 なら X の印があります。印は全部出ているので、印のないとなりどうしは、足して 5 にも 10 にもなりません。',
        'クロプキ：となり合う2マスの数字が1つ違いなら間に白丸（中が白い丸）、片方がもう片方の2倍なら黒丸（塗った丸）があります。丸は全部出ているので、丸のないとなりどうしは、どちらでもありません。1 と 2 の間は、白丸と黒丸のどちらかです。',
        '偶奇：丸の印があるマスには奇数（1・3・5・7・9）、四角の印があるマスには偶数（2・4・6・8）が入ります。印のないマスは、どちらも入ります。',
        '2面連結・4面連結：9×9 の盤が2つ・4つ、角のブロックを1つずつ共有してつながります。どの盤も、行・列・ブロックに 1〜9 が1つずつ。共有するブロック（色の付いた破線の枠）の数字は、両方の盤の行と列に効きます。盤は、上の小さな図か名前のボタンで切り替えます。'
    ],
    controls: 'マスを押して選び、下の数字のボタンで入れます。「メモ」にすると、候補の数字を小さく書いておけます。「候補を書く」で、メモのないマスに候補をまとめて書けます。「消す」で選んだマスを消します。',
    controlsShort: 'マスを選び、下の数字で入れる',
    // ハイパーと連結の盤は、やさしいでも 9×9
    difficulties: { easy: `${sizeLabel('easy')}（一部の盤は 9×9）`, normal: sizeLabel('normal'), hard: `${sizeLabel('hard')}（数字が少なめ）` },
    // CPU が1手（ヒント1つ分：数字1つ）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 2.5,
    variants: {
        label: '盤',
        options: [{ id: 'standard', label: 'ふつう' }, { id: 'diagonal', label: '対角線' }, { id: 'jigsaw', label: 'ジグソー' }, { id: 'greater', label: '大小' }, { id: 'arrow', label: '矢印' }, { id: 'twin', label: '2面連結' }, { id: 'ring', label: '4面連結' }, { id: 'thermo', label: '温度計' }, { id: 'knight', label: '桂馬' }, { id: 'sandwich', label: 'はさみ和' }, { id: 'nonconsecutive', label: '非連続' }, { id: 'hyper', label: 'ハイパー' }, { id: 'xv', label: 'XV' }, { id: 'kropki', label: 'クロプキ' }, { id: 'parity', label: '偶奇' }],
        seed: variantSeed,
        of: variantOfSeed
    },
    // 遊び方の図（examples.js）
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, grid } = countSolutions(puzzle, limit);
        return {
            count,
            solution: grid ? { values: grid.map((d, i) => (puzzle.givens[i] ? 0 : d)), notes: new Array(grid.length).fill(0) } : null
        };
    },

    initialState: (puzzle) => ({ values: new Array(puzzle.givens.length).fill(0), notes: new Array(puzzle.givens.length).fill(0) }),

    applyInput(puzzle, state, input) {
        // 候補を全部書く：メモのない空きマスにだけ書く（自分で書いたメモは残す）
        if (input?.type === 'fill') {
            const geo = geometry(puzzle);
            const grid = filledGrid(puzzle, state.values);
            const cand = candidatesOf(geo, grid);
            // 偶奇の印に合わない数字は書かない
            puzzle.parity?.forEach((mark, i) => { if (mark) cand[i] &= mark === 1 ? 0b1010101010 : 0b10101010100; });
            const notes = state.notes.map((note, i) => note || (grid[i] ? 0 : cand[i]));
            return notes.some((note, i) => note !== state.notes[i]) ? { values: state.values, notes } : state;
        }
        if (!input || (input.type !== 'set' && input.type !== 'note')) return state;
        const { cell, value } = input;
        if (!Number.isInteger(cell) || cell < 0 || cell >= puzzle.givens.length || puzzle.givens[cell]) return state;
        if (!Number.isInteger(value) || value < 0 || value > puzzle.size) return state;
        if (input.type === 'note') {
            if (value === 0 || state.values[cell]) return state;
            const notes = state.notes.slice();
            notes[cell] ^= 1 << value;
            return { values: state.values, notes };
        }
        if (state.values[cell] === value && !state.notes[cell]) return state;
        const values = state.values.slice();
        values[cell] = value;
        const notes = state.notes.slice();
        notes[cell] = 0;
        // 書いた数字は、同じ行・列・ブロックのメモから外す
        if (value) {
            const bit = 1 << value;
            for (const p of geometry(puzzle).peers[cell]) notes[p] &= ~bit;
        }
        return { values, notes };
    },

    // 解けたか（すべて埋まり、どのまとまりにも同じ数字がない）と、同じまとまりに同じ数字がある、書いたマス
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const geo = geometry(puzzle);
        const grid = filledGrid(puzzle, state.values);
        const clash = new Set();
        for (const unit of geo.units) {
            const seen = new Map();
            for (const cell of unit.cells) {
                const d = grid[cell];
                if (!d) continue;
                if (seen.has(d)) {
                    clash.add(cell);
                    clash.add(seen.get(d));
                } else seen.set(d, cell);
            }
        }
        extraClashes(puzzle, grid).forEach(cell => clash.add(cell));
        const errors = [...clash].filter(cell => !puzzle.givens[cell]).sort((a, b) => a - b);
        return { solved: !clash.size && grid.every(Boolean), errors };
    },

    // 次の一手：まちがった数字があれば消す。なければ、理屈で一つに決まるマスを示す（決まらなければ答えを1つ示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || sudoku.check(puzzle, state).solved) return null;
        const answer = solutionGrid(puzzle);
        const wrong = state.values.findIndex((v, i) => v && !puzzle.givens[i] && v !== answer[i]);
        if (wrong >= 0) {
            return { input: { type: 'set', cell: wrong, value: 0 }, cells: [wrong], message: 'この数字はちがいます。消しましょう' };
        }
        const geo = geometry(puzzle);
        const grid = filledGrid(puzzle, state.values);
        const cand = candidatesOf(geo, grid);
        const extra = hasExtra(puzzle);
        // cells は、数字の入るマスが先で、続けて根拠のマス
        const show = (cell, value, message, basis = []) => ({ input: { type: 'set', cell, value }, cells: [cell, ...new Set(basis.filter(c => c !== cell))], message });
        const step = easiest(geo, grid, cand);
        if (step?.kind === 'naked') return show(step.cell, step.value, `このマスに入るのは ${step.value} だけです（同じ行・列・${blockName(puzzle)}にない数字）`);
        if (step) return show(step.cell, step.value, `${unitName(puzzle, step.unit)}で ${step.value} が入るのは、このマスだけです`, step.unit.cells);
        if (extra) {
            const found = extraStep(puzzle, geo, grid);
            if (found) {
                const mark = extraMark(puzzle);
                const more = found.narrowedMore ? 'と、ほかのマスの候補の重なり' : '';
                return show(found.cell, found.value, `${mark}${more}で候補をしぼると、このマスは ${found.value} に決まります`);
            }
        }
        const next = extra ? null : narrowed(puzzle, geo, grid);
        if (next) {
            const texts = next.steps.slice(0, 2).map(x => stepText(puzzle, x)).join('。');
            const more = next.steps.length > 2 ? '。ほかの所も同じようにしぼると' : '。すると';
            return show(next.cell, next.value, `${texts}${more}、このマスは${next.how}です`, next.steps.flatMap(x => x.spots));
        }
        let best = -1;
        grid.forEach((d, i) => { if (!d && (best < 0 || bitCount(cand[i]) < bitCount(cand[best]))) best = i; });
        return { ...show(best, answer[best], `${cellName(puzzle, best)}は ${answer[best]} です`), answerOnly: true };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const cell = randomInt(random, puzzle.givens.length);
        if (random() < 0.2) return { type: 'note', cell, value: 1 + randomInt(random, puzzle.size) };
        return { type: 'set', cell, value: randomInt(random, puzzle.size + 1) };
    },

    render
};

export default sudoku;
