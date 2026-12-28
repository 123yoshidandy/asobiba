/**
 * タングラム（正方形を切った7枚の板で、影の形を作る）
 * 問題は { id, loops, seams }（影の輪郭と、やさしいで見せる板の境目）。状態と座標の形は logic.js の先頭
 * 入力は { k, to: [ax, bx, ay, by], r, f, on }（板 k をその向きで置く・台の下に戻す）
 * 答えは1つとは限らない（check は、影をすき間なく・重なりなく埋めたかで判定する）
 */

import { KINDS, NAMES, validPuzzle, validState, polygon, outline, packPoint, overlapping, solved, shapeKey } from './logic.js';
import PROBLEMS from './problems.js';
import { choice } from './choice.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

export { PROBLEMS };
const ALL = new Map(Object.values(PROBLEMS).flat().map(p => [p.id, p]));
export const problemsOf = (difficulty) => PROBLEMS[difficulty] ?? PROBLEMS.normal;
export const problemById = (id) => ALL.get(id) ?? null;

// 問題の答え（状態の形）
export const solutionState = (problem) => ({ p: problem.s.map(([r, f, x, y]) => [x, 0, y, 0, r, f, 1]) });

const cache = new Map();
export function buildProblem(problem, difficulty) {
    const key = `${difficulty}:${problem.id}`;
    if (!cache.has(key)) {
        const polys = solutionState(problem).p.map((p, i) => polygon(KINDS[i], p));
        const loops = outline(polys).map(loop => loop.map(packPoint));
        // やさしいは、大きい三角1枚と正方形の境目を見せる
        const seams = difficulty === 'easy' ? [0, 5].map(i => polys[i].map(packPoint)) : [];
        cache.set(key, JSON.stringify({ id: problem.id, title: problem.title, loops, seams }));
    }
    return JSON.parse(cache.get(key));
}

const indexOf = (seed, difficulty) => Math.abs(Math.trunc(seed)) % problemsOf(difficulty).length;

// 台の下にある、はじめの状態
const initialState = () => ({ p: KINDS.map(() => [0, 0, 0, 0, 0, 0, 0]) });

function applyInput(puzzle, state, input) {
    if (!validState(state) || !input || typeof input !== 'object') return state;
    const { k, to, r, f, on } = input;
    if (!Number.isInteger(k) || k < 0 || k >= KINDS.length || !Array.isArray(to) || to.length !== 4) return state;
    const piece = [...to, r, f, on];
    const next = { p: state.p.map((p, i) => (i === k ? piece : p)) };
    if (!validState(next) || piece.every((v, i) => v === state.p[k][i])) return state;
    return next;
}

// 次の一手：まだ答えの場所にない板を1枚、正しい場所へ（大きい板から）
function hint(puzzle, state) {
    const problem = problemById(puzzle?.id);
    if (!problem || !validState(state) || solved(puzzle, state)) return null;
    const answer = solutionState(problem).p;
    const slots = answer.map((p, i) => ({ i, key: shapeKey(KINDS[i], p), piece: p }));
    const used = new Set();
    state.p.forEach((p, k) => {
        if (!p[6]) return;
        const key = shapeKey(KINDS[k], p);
        const slot = slots.find(s => !used.has(s.i) && KINDS[s.i] === KINDS[k] && s.key === key);
        if (slot) { used.add(slot.i); used.add(`k${k}`); }
    });
    const slot = slots.find(s => !used.has(s.i));
    if (!slot) return null;
    const free = state.p.map((p, k) => k).filter(k => KINDS[k] === KINDS[slot.i] && !used.has(`k${k}`));
    const k = free.find(i => !state.p[i][6]) ?? free[0];
    const [ax, bx, ay, by, r, f] = slot.piece;
    const input = { k, to: [ax, bx, ay, by], r, f, on: 1 };
    return { input, cells: [input], message: `${NAMES[k]}は、点線の場所に置きます`, answerOnly: true };
}

const sevenPlates = {
    id: 'seven-plates',
    name: 'タングラム',
    rules: [
        '正方形を切った7枚の板（大きい三角2枚・中の三角1枚・小さい三角2枚・正方形1枚・平行四辺形1枚）で、影の形を作るパズルです。',
        '7枚を全部使って、影をすき間なく・重なりなく埋めればクリアです。影からはみ出してもいけません。置き方は1通りとは限りません。',
        '板は45度ずつ回せます。平行四辺形は、裏返すと向きの違う形になります。近くの角や辺には、板が自動で吸いつきます。',
        '赤い斜線の板は、ほかの板と重なっています。'
    ],
    controls: '板を指で引いて置きます。板を押して選び、「回す」「裏返す」で向きを変えます。台の下まで引くと、板を戻せます。',
    controlsShort: '板を引いて置く。押して選んで回す',
    answerNote: 'どの形も、7枚で作れます。解き方は1通りとは限りません。',
    hintTarget: '板を1枚置く場所',
    difficulties: {
        easy: '板の境目が一部見える形',
        normal: '影だけの形',
        hard: '境目がかくれた、まとまった形'
    },
    // CPU が板1枚にかける秒数の目安（ふつう）
    cpuSecondsPerStep: 18,
    examples,

    pickSeed: (difficulty) => choice[difficulty] ?? null,
    problemKey: (seed, difficulty) => indexOf(seed, difficulty),

    generate(seed, difficulty) {
        return buildProblem(problemsOf(difficulty)[indexOf(seed, difficulty)], difficulty);
    },

    // 作った時の置き方を答えにする（ほかの置き方もありうるので、count は「作れるか」）
    solve(puzzle) {
        const problem = problemById(puzzle?.id);
        return problem ? { count: 1, solution: solutionState(problem) } : { count: 0, solution: null };
    },

    initialState,
    applyInput,

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(state)) return { solved: false, errors: [] };
        return { solved: solved(puzzle, state), errors: overlapping(state) };
    },

    hint,

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const x = Math.floor(random() * 16);
        const y = Math.floor(random() * 16);
        return { k: randomInt(random, KINDS.length), to: [x, 0, y, 0], r: randomInt(random, 8), f: randomInt(random, 2), on: 1 };
    },

    render
};

export default sevenPlates;
