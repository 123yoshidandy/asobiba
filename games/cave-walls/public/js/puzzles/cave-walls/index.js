/**
 * どうくつ見通し（Cave／Corral）
 * 問題・状態・入力の形は logic.js の先頭。理屈だけで解ける問題だけを使うので、解は1つで、ヒントも理由を示せる
 * やさしいは 5×5（数字だけの理屈）、ふつうは 7×7（つながりの理屈が要る）、むずかしいは 8×8（仮に置いて確かめる理屈が要る）
 * ヒントの cells は、印を付ける（消す）マスの番号と、理由になるマス { why: 番号 }
 */

import { generate, countSolutions, deduce, solveGrid, gridOf, sight, shapeOf, validPuzzle, EMPTY, WALL, DOT, OPEN, ROCK, UNKNOWN, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const validState = (puzzle, state) => Array.isArray(state?.cells) && state.cells.length === puzzle.numbers.length
    && state.cells.every(v => v === EMPTY || v === WALL || v === DOT);

// 答え（0 洞窟・1 岩の盤）。ヒントで何度も使うので、問題ごとに覚えておく
const answers = new Map();
function answerOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!answers.has(key)) {
        if (answers.size > 20) answers.delete(answers.keys().next().value);
        const solved = solveGrid(puzzle);
        answers.set(key, solved.solved ? solved.grid : countSolutions(puzzle, 1).grid);
    }
    return answers.get(key);
}

// 状態を解き方の盤にする（数字のマスと「・」は洞窟、塗ったマスは岩、ほかは未定）
const marked = (puzzle, state) => state.cells.map((v, i) => (puzzle.numbers[i] || v === DOT ? OPEN : v === WALL ? ROCK : UNKNOWN));

// pass を満たすマスのかたまり
function groups(puzzle, pass) {
    const { neighbors } = shapeOf(puzzle.width, puzzle.height);
    const seen = new Uint8Array(puzzle.numbers.length);
    const list = [];
    for (let start = 0; start < seen.length; start++) {
        if (seen[start] || !pass(start)) continue;
        const group = [start];
        seen[start] = 1;
        for (let k = 0; k < group.length; k++) {
            for (const next of neighbors[group[k]]) {
                if (!seen[next] && pass(next)) {
                    seen[next] = 1;
                    group.push(next);
                }
            }
        }
        list.push(group);
    }
    return list;
}

const REASONS = {
    full: (v) => `${v} はもう ${v} マス見通せています。この先は岩です`,
    over: (v) => `ここが洞窟だと、${v} から見通せるマスが ${v} を超えるので岩です`,
    need: (v) => `${v} に足りるには、この向きの光るマスは洞窟です`,
    apart: () => 'ここは数字の洞窟とつながれないので岩です',
    inside: () => 'ここは端までつながれないので洞窟です',
    bridge: () => 'ここを岩にすると洞窟が分かれるので、洞窟です',
    escape: () => 'ここを洞窟にすると、岩が端から切り離されるので岩です'
};

const caveWalls = {
    id: 'cave-walls',
    name: 'どうくつ見通し',
    rules: [
        'マスを塗って岩にし、残りを洞窟にします。数字のマスは、いつも洞窟です。',
        '数字は、そのマスから縦と横にまっすぐ見通せる洞窟のマスの数です。数字のマス自身も数えます。岩があると、その先は見えません。',
        '洞窟は、縦横のつながりで全部がひとつにつながります。',
        '岩は、どのかたまりも盤の端につながります。洞窟に囲まれて取り残された岩はできません（ななめは、つながりに数えません）。'
    ],
    controls: '下の「岩」か「・（洞窟）」を選んで、マスを押すかなぞります。同じ印のマスから始めると消します。',
    controlsShort: '押すかなぞって岩を塗る',
    hintTarget: '次に決まるマスと、その理由',
    difficulties: { easy: '5×5', normal: '7×7', hard: '8×8' },
    cpuSecondsPerStep: 4,
    examples,

    generate(seed, difficulty) {
        return generate(seed, SPECS[difficulty] ? difficulty : 'normal');
    },

    solve(puzzle, limit = 2) {
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        const { count, grid } = countSolutions(puzzle, limit);
        return { count, solution: grid && { cells: grid.map(v => (v === ROCK ? WALL : EMPTY)) } };
    },

    initialState: (puzzle) => ({ cells: new Array(puzzle.numbers.length).fill(EMPTY) }),

    applyInput(puzzle, state, input) {
        if (!input || !Array.isArray(input.cells) || !input.cells.length || ![EMPTY, WALL, DOT].includes(input.value)) return state;
        if (!input.cells.every(cell => Number.isInteger(cell) && cell >= 0 && cell < puzzle.numbers.length && (!puzzle.numbers[cell] || input.value === EMPTY))) return state;
        if (input.cells.every(cell => state.cells[cell] === input.value)) return state;
        const cells = state.cells.slice();
        input.cells.forEach(cell => { cells[cell] = input.value; });
        return { cells };
    },

    // 解けたか（塗ったマスを岩、ほかを洞窟として、決まりをすべて満たす）と、まちがいの見えるマス
    // （見通せる数が多すぎる・もう足りない数字、岩で分かれた洞窟、「・」と数字に閉じこめられた岩）
    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        const grid = marked(puzzle, state);
        const errors = new Set();
        let exact = true;
        puzzle.numbers.forEach((n, cell) => {
            if (!n) return;
            const { known, max } = sight(puzzle, grid, cell);
            if (known > n || max < n) errors.add(cell);
            if (max !== n) exact = false;
        });
        // 岩で分かれた洞窟（数字か「・」があるかたまりが2つ以上なら、大きいもの以外）
        const caves = groups(puzzle, i => grid[i] !== ROCK);
        const known = caves.filter(group => group.some(i => grid[i] === OPEN)).sort((a, b) => b.length - a.length);
        known.slice(1).forEach(group => group.filter(i => grid[i] === OPEN).forEach(i => errors.add(i)));
        const { border } = shapeOf(puzzle.width, puzzle.height);
        const edge = new Set(border);
        groups(puzzle, i => grid[i] !== OPEN)
            .filter(group => !group.some(i => edge.has(i)))
            .forEach(group => group.filter(i => grid[i] === ROCK).forEach(i => errors.add(i)));
        // 解けたかは、何も書いていないマスを洞窟として確かめる
        const connected = caves.length === 1;
        const anchored = groups(puzzle, i => grid[i] === ROCK).every(group => group.some(i => edge.has(i)));
        return { solved: exact && connected && anchored, errors: [...errors].sort((a, b) => a - b) };
    },

    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || caveWalls.check(puzzle, state).solved) return null;
        const answer = answerOf(puzzle);
        if (!answer) return null;
        const wrong = [];
        state.cells.forEach((v, cell) => {
            if ((v === WALL && answer[cell] !== ROCK) || (v === DOT && answer[cell] !== OPEN)) wrong.push(cell);
        });
        if (wrong.length) return { input: { cells: wrong, value: EMPTY }, cells: wrong, message: 'まちがった印があります。消しましょう' };
        const step = deduce(puzzle, marked(puzzle, state));
        if (step) {
            const value = step.value === ROCK ? WALL : DOT;
            const why = step.why === null ? [] : [{ why: step.why }];
            const message = step.rule === 'trial'
                ? `このマスを${step.value === ROCK ? '洞窟' : '岩'}にすると、行き詰まります。${step.value === ROCK ? '岩' : '洞窟'}です`
                : REASONS[step.rule](puzzle.numbers[step.why]);
            return { input: { cells: step.cells, value }, cells: [...step.cells, ...why], message };
        }
        // 理屈で決まらないときは、答えの岩を1つ示す（理屈で解ける問題では起きない）
        const cell = gridOf(puzzle).findIndex((v, i) => answer[i] === ROCK && state.cells[i] !== WALL);
        if (cell < 0) return null;
        return { input: { cells: [cell], value: WALL }, cells: [cell], message: 'このマスは岩です', answerOnly: true };
    },

    randomInput(puzzle, state, random) {
        return { cells: [randomInt(random, puzzle.numbers.length)], value: randomInt(random, 3) };
    },

    render
};

export default caveWalls;
