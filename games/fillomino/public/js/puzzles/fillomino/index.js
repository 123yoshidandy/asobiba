/**
 * フィルオミノ（Fillomino）
 * 空きのマスに数字を入れて、同じ数字が縦横につながったかたまりの大きさが、その数字と同じになるようにする
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 5×5（数字 1〜5）、ふつうは 7×7（1〜6）、むずかしいは 9×9（1〜9）
 * ステージは、難しさごとに10面（stages.js）
 */

import { generate, countSolutions, solutionCells, judge, simpleDeduction, exclusions, bottleneck, commonCell, trialCell, components, geometry, cellName, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    const max = puzzle?.max;
    return Number.isInteger(size) && size >= 2 && size <= 12 && Number.isInteger(max) && max >= 2 && max <= 9
        && Array.isArray(puzzle.grid) && puzzle.grid.length === size * size
        && puzzle.grid.every(g => Number.isInteger(g) && g >= 0 && g <= max);
};
const validState = (puzzle, state) => Array.isArray(state?.cells) && state.cells.length === puzzle.grid.length
    && state.cells.every((v, i) => Number.isInteger(v) && v >= 0 && v <= puzzle.max && (puzzle.grid[i] === 0 || v === puzzle.grid[i]));

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}（数字 1〜${SPECS[difficulty].max}）`;

const fillomino = {
    id: 'fillomino',
    name: 'フィルオミノ',
    rules: [
        '空いているマスに数字を入れます。同じ数字が縦か横につながったかたまりの大きさが、その数字と同じになるようにします（1 は1マスだけ、3 は3マスのかたまり、5 は5マスのかたまり）。',
        '入れる数字は、1 から、下の数字ボタンにあるいちばん大きい数字までです。最初から書いてある数字（ヒント）は、変えられません。ヒントの数字もかたまりの一部ですが、ヒントが1つもないかたまりもあります。',
        '同じ数字のかたまりが、となりあって1つにつながってしまってはいけません。たとえば 3 のかたまりのとなりに 3 を置くと、大きさが 3 を超えてしまいます。',
        '全部のマスが埋まって、どのかたまりも数字と同じ大きさになれば完成です。答えは1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: '下の数字ボタンで、書き込む数字を選びます。マスを押すとその数字が入り、同じ数字のマスをもう一度押すと消えます。なぞると、空きのマスに続けて書けます（消すなぞりは、始めのマスと同じ数字だけを消します）。「消す」を選ぶと、押したマスを空きにできます。',
    controlsShort: '下で数字を選び、マスを押すかなぞる',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 3.3,
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
    stages: DIFFICULTY_IDS.flatMap(difficulty => STAGES[difficulty].map(seed => ({ difficulty, seed }))),

    generate,

    solve(puzzle, limit = 2) {
        const { count, cells } = countSolutions(puzzle, limit);
        return { count, solution: cells ? { cells } : null };
    },

    initialState: (puzzle) => ({ cells: puzzle.grid.slice() }),

    applyInput(puzzle, state, input) {
        if (!input || input.type !== 'set') return state;
        // 1マス（cell）か、なぞった何マスか（cells）
        const { value } = input;
        const targets = Array.isArray(input.cells) ? input.cells : [input.cell];
        if (!targets.every(cell => Number.isInteger(cell) && cell >= 0 && cell < puzzle.grid.length && puzzle.grid[cell] === 0)) return state;
        if (!Number.isInteger(value) || value < 0 || value > puzzle.max) return state;
        if (targets.every(cell => state.cells[cell] === value)) return state;
        const cells = state.cells.slice();
        targets.forEach(cell => { cells[cell] = value; });
        return { cells };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const { solved, errors } = judge(puzzle, state);
        return { solved, errors };
    },

    // 次の一手：答えとちがう数字があれば消す。なければ、理屈で決まるマスを理由つきで示す（決まらなければ、答えの1マスを示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || fillomino.check(puzzle, state).solved) return null;
        const answer = solutionCells(puzzle);
        if (!answer) return null;
        const wrong = state.cells.findIndex((v, i) => v !== 0 && v !== answer[i]);
        if (wrong >= 0) {
            return { input: { type: 'set', cell: wrong, value: 0 }, cells: [wrong], message: `この ${state.cells[wrong]} はちがいます。消しましょう` };
        }
        const pick = simpleDeduction(puzzle, state.cells);
        if (pick) {
            const message = pick.rule === 'forced'
                ? `この ${pick.value} のかたまりは、あと${pick.need}マス足りません。広げられるマスは、ここ1つだけです。だから、ここも ${pick.value} です`
                : `となりに完成したかたまりがあって、つなげてはいけない数字が出てきます。それを除くと、ここに入れられるのは ${pick.value} だけです`;
            return { input: { type: 'set', cell: pick.cell, value: pick.value }, cells: [pick.cell, ...pick.from], message };
        }
        const hintAt = (cell, value, message, from = []) => ({ input: { type: 'set', cell, value }, cells: [cell, ...from], message });
        const info = exclusions(puzzle, state.cells);
        // このマスを使わないと、広がれないかたまり
        const narrow = bottleneck(puzzle, state.cells, info);
        if (narrow) return hintAt(narrow.cell, narrow.value, `この ${narrow.value} のかたまりは、このマスを使わないと ${narrow.value} マスまで広がれません。だから、ここは ${narrow.value} です`, narrow.from);
        // ほかの数字がすべて入らないマス
        for (let cell = 0; cell < state.cells.length; cell++) {
            if (state.cells[cell] !== 0 || puzzle.max - info.why[cell].size !== 1) continue;
            const value = answer[cell];
            const listed = (kind) => [...info.why[cell]].filter(x => x[1] === kind).map(x => x[0]).join('・');
            const big = listed('big');
            const small = listed('narrow');
            const reasons = [big && `${big} を入れると同じ数字がつながりすぎ`, small && `${small} は広がる場所が足りず`].filter(Boolean).join('、');
            return hintAt(cell, value, `ここは、${reasons}、入るのは ${value} だけです`, geometry(puzzle.size).neighbors[cell].filter(nb => state.cells[nb] !== 0));
        }
        // かたまりの広げ方のすべてが通るマス
        const common = commonCell(puzzle, state.cells, info);
        if (common) return hintAt(common.cell, common.value, `この ${common.value} のかたまりの広げ方をすべて考えると、どれもこのマスを通ります。だから、ここは ${common.value} です`, common.from);
        // 仮に入れると行き詰まる
        const tried = trialCell(puzzle, state.cells, info);
        if (tried) {
            const rest = tried.others > 1 ? 'ほかの数字も行き詰まるので、' : '';
            return hintAt(tried.cell, tried.value, `ここを ${tried.other} にすると、先で${tried.reason}。${rest}ここは ${tried.value} です`);
        }
        // 答えの1マスを示す：広げ終わっていないかたまりのとなりから
        const { size } = puzzle;
        const { neighbors } = geometry(size);
        const { comp, sizes, values } = components(size, state.cells);
        const empties = state.cells.map((v, i) => (v === 0 ? i : -1)).filter(i => i >= 0);
        const next = empties.find(i => neighbors[i].some(nb => comp[nb] >= 0 && sizes[comp[nb]] < values[comp[nb]] && answer[i] === values[comp[nb]]))
            ?? empties.find(i => neighbors[i].some(nb => state.cells[nb] !== 0)) ?? empties[0];
        return hintAt(next, answer[next], `${cellName(size, next)}は ${answer[next]} です（理屈では決めにくいので、答えを1つ示します）`);
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        return { type: 'set', cell: randomInt(random, puzzle.grid.length), value: randomInt(random, puzzle.max + 1) };
    },

    render
};

export default fillomino;
