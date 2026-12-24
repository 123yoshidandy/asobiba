/**
 * アクアリウム（Aquarium）
 * N×N の盤が、太い線で囲まれた「水槽」に分かれている。水槽に水を入れて、各行・各列の水が入るマスの数を、書かれた数字に合わせる
 * 水は下からたまり、1つの水槽の中では、同じ行のマスは、すべて水が入るか、すべて入らない
 * 問題・状態・入力の形は logic.js の先頭。解は必ず1つ
 * やさしいは 5×5、ふつうは 7×7、むずかしいは 9×9
 * ステージは、難しさごとに10面（stages.js）
 */

import {
    generate, countSolutions, solutionLevels, judge, tanksOf, fullDomains, propagate, lookaheadDeduction, single,
    lineName, lineDeduction, SPECS, surfaceRow
} from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { randomInt } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];

const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    if (!Number.isInteger(size) || size < 2 || size > 10) return false;
    const n = size * size;
    const okList = (list) => Array.isArray(list) && list.length === size && list.every(v => Number.isInteger(v) && v >= 0 && v <= size);
    if (!okList(puzzle.rows) || !okList(puzzle.cols)) return false;
    if (!Array.isArray(puzzle.regions) || puzzle.regions.length !== n || !puzzle.regions.every(g => Number.isInteger(g) && g >= 0 && g < n)) return false;
    return new Set(puzzle.regions).size === Math.max(...puzzle.regions) + 1;
};
const validState = (puzzle, state) => {
    if (!Array.isArray(state?.levels)) return false;
    const tanks = tanksOf(puzzle);
    return state.levels.length === tanks.length && state.levels.every((L, g) => Number.isInteger(L) && L >= 0 && L <= tanks[g].k);
};

const sizeLabel = (difficulty) => `${SPECS[difficulty].size}×${SPECS[difficulty].size}`;

// 水槽 g を、水の量 level にしたときに光らせるマス（水面の行。水がなければ、底の行）
const focusCells = (tank, level) => tank.rowCells[level > 0 ? surfaceRow(tank, level) : tank.rmax];

const resultText = (tank, level) => (level === 0 ? 'この水槽には水が入りません' : `この水槽の水面は、水槽の下から ${level} 段目（盤の上から ${surfaceRow(tank, level) + 1} 行目）です`);

// ヒントの理由（ほかの水槽の入れ方の幅から決まる水槽）
function deductionMessage(puzzle, tank, level, why) {
    const result = resultText(tank, level);
    if (!why) return `行と列の数字を合わせて考えると、${result}`;
    const name = lineName(puzzle.size, why.line);
    const unit = why.line < puzzle.size ? '行' : '列';
    const target = why.line < puzzle.size ? puzzle.rows[why.line] : puzzle.cols[why.line - puzzle.size];
    const reason = why.kind === 'low'
        ? `${name}の数字は ${target} です。ほかの水槽がこの${unit}に入れられる水は、多くても ${why.others} マスなので、この水槽は、この${unit}に水を ${why.bound} マス以上入れる必要があります`
        : `${name}の数字は ${target} です。ほかの水槽は、この${unit}に水を少なくとも ${why.others} マス入れるので、この水槽が入れられる水は、多くても ${why.bound} マスです`;
    return `${reason}。ほかの行・列の数字もあわせて考えると、${result}`;
}

// 線1本だけで決まる水槽の理由。下限と上限の両方で決まるときは、両方を言う
function lineMessage(puzzle, tank, level, { line, others, bounds, low, high }) {
    const unit = line < puzzle.size ? '行' : '列';
    const target = line < puzzle.size ? puzzle.rows[line] : puzzle.cols[line - puzzle.size];
    const head = `${lineName(puzzle.size, line)}の数字は ${target} です。ほかの水槽がこの${unit}に`;
    let reason;
    if (low && high) {
        const [min, max] = bounds;
        const range = min === max ? `ちょうど ${min} マス` : `${min}〜${max} マス`;
        const other = others[0] === others[1] ? `${others[0]} マス` : `${others[0]}〜${others[1]} マス`;
        reason = `${head}入れる水は ${other}なので、この水槽がこの${unit}に入れる水は${range}です`;
    } else if (low) {
        reason = `${head}入れられる水は、多くても ${others[1]} マスなので、この水槽は、この${unit}に水を ${bounds[0]} マス以上入れる必要があります`;
    } else {
        reason = `${head}は水を少なくとも ${others[0]} マス入れるので、この水槽が入れられる水は、多くても ${bounds[1]} マスです`;
    }
    return `${reason}。だから、${resultText(tank, level)}`;
}

const lookaheadMessage = (tank, level) => `この水槽の水の量を、ほかの量にすると、ほかの水槽が次々に決まっていき、どこかの行か列の数字が作れなくなります。だから、${resultText(tank, level)}`;

// 水の量を決める入力。減るときは value: 0（消す音）
const levelInput = (state, region, level) => ({ type: 'level', region, level, ...(level < state.levels[region] ? { value: 0 } : {}) });

const aquarium = {
    id: 'aquarium',
    name: 'アクアリウム',
    rules: [
        '太い線で囲まれた「水槽」に水を入れて、盤の外の数字にぴったり合わせるパズルです。水は下からたまり、水面の高さは、1つの水槽の中では同じです。',
        'つまり、同じ水槽の中の同じ行のマスは、すべて水が入るか、すべて入らないかのどちらかです。水槽の形がくぼんでいても、同じ行なら同じです。',
        '右の数字は、その行で水が入るマスの数、下の数字は、その列で水が入るマスの数です。',
        'どの行も、どの列も、数字にちょうど合えば完成です。答えが1つだけになるように作ってあります。当てずっぽうはいりません。'
    ],
    controls: 'マスを押すと、そのマスの高さまで水が入ります。水面のマスをもう一度押すと、水が1段減ります。押したまま上下に動かして、水の高さを直せます。',
    controlsShort: '押して水を入れる。上下になぞって直す',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    // CPU が1手（ヒント1つ分）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 15.0,
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
    stages: DIFFICULTY_IDS.flatMap(difficulty => STAGES[difficulty].map(seed => ({ difficulty, seed }))),

    generate,

    solve(puzzle, limit = 2) {
        const { count, levels } = countSolutions(puzzle, limit);
        return { count, solution: levels ? { levels } : null };
    },

    initialState: (puzzle) => ({ levels: new Array(tanksOf(puzzle).length).fill(0) }),

    applyInput(puzzle, state, input) {
        if (!input || input.type !== 'level') return state;
        const { region, level } = input;
        const tanks = tanksOf(puzzle);
        if (!Number.isInteger(region) || region < 0 || region >= tanks.length) return state;
        if (!Number.isInteger(level) || level < 0 || level > tanks[region].k) return state;
        if (state.levels[region] === level) return state;
        const levels = state.levels.slice();
        levels[region] = level;
        return { levels };
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const { solved, errors } = judge(puzzle, state);
        return { solved, errors };
    },

    // 次の一手：答えより高い水があれば、空にするように言う（低い水は、途中として、そこから先を考える）。なければ、理屈で決まる水槽を理由つきで示す（先読みでも決まらなければ、答えを1つ示す）
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || aquarium.check(puzzle, state).solved) return null;
        const answer = solutionLevels(puzzle);
        if (!answer) return null;
        const tanks = tanksOf(puzzle);
        const levels = state.levels;
        const wrong = tanks.find(t => levels[t.id] > answer[t.id]);
        if (wrong) {
            return {
                input: levelInput(state, wrong.id, 0),
                cells: focusCells(wrong, levels[wrong.id]),
                message: answer[wrong.id] === 0
                    ? 'この水槽には水が入りません。入れた水を抜きましょう'
                    : 'この水槽の水は、高すぎます。いったん水を抜きましょう'
            };
        }
        const pending = (g) => levels[g] !== answer[g];
        // 答えと同じ水は決まったものとし、低い水は「いまの高さ以上」を候補にする
        const start = fullDomains(puzzle).map((d, g) => {
            if (levels[g] === 0) return d;
            return levels[g] === answer[g] ? 1 << answer[g] : d & ~((1 << levels[g]) - 1);
        });
        // 線1本だけで決まる水槽があれば、それを先に示す
        const simple = lineDeduction(puzzle, start, pending);
        if (simple) {
            const { tank, level, why } = simple;
            return {
                input: levelInput(state, tank, level),
                cells: [...focusCells(tanks[tank], level), puzzle.size * puzzle.size + why.line],
                message: lineMessage(puzzle, tanks[tank], level, why)
            };
        }
        const p = propagate(puzzle, start);
        const direct = tanks.find(t => pending(t.id) && single(p.domains[t.id]) === answer[t.id]);
        if (direct) {
            return {
                input: levelInput(state, direct.id, answer[direct.id]),
                cells: [...focusCells(direct, answer[direct.id]), ...(p.why[direct.id] ? [puzzle.size * puzzle.size + p.why[direct.id].line] : [])],
                message: deductionMessage(puzzle, direct, answer[direct.id], p.why[direct.id])
            };
        }
        const look = lookaheadDeduction(puzzle, p.domains, g => !pending(g));
        const g = look ? look.tank : tanks.find(t => pending(t.id)).id;
        return {
            input: levelInput(state, g, answer[g]),
            cells: focusCells(tanks[g], answer[g]),
            message: look ? lookaheadMessage(tanks[g], answer[g]) : resultText(tanks[g], answer[g])
        };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const tanks = tanksOf(puzzle);
        const region = randomInt(random, tanks.length);
        return { type: 'level', region, level: randomInt(random, tanks[region].k + 1) };
    },

    render
};

export default aquarium;
