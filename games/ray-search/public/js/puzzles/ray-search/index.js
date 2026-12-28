/**
 * ブラックボックス
 * 盤の外から光線を打ち、吸収・反射・出た場所から、隠れた玉を当てる。問題の形は logic.js の先頭
 * 状態：{ marks: [マスごとに 0 空き・1 玉・2 ないと思う], fired: [打った端], wrong: [外れた置き方], done }
 * 入力：{ type: 'fire', port }・{ type: 'mark', cell, value }・{ type: 'answer' }
 * 打った光線と外れた答え合わせは取り消せない（画面で待った・最初からを出さない）。点は、打った数＋外れ×MISS_COST
 * 光らせる番号（cells）は、マスの番号と、端は 1000＋端の番号
 */

import { generate, countSolutions, endsOf, search, HIT, BACK, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { portName, cellName } from './shared.js';
import { randomInt } from '../../random.js';

export const MISS_COST = 5;
export const PORT_BASE = 1000;
const HINT_LEAVES = 3000;

const validPuzzle = (p) => Number.isInteger(p?.size) && p.size >= 3 && p.size <= 8 && Number.isInteger(p.balls) && p.balls >= 1 && p.balls <= 6
    && Array.isArray(p.ends) && p.ends.length === p.size * 4 && p.ends.every(e => Number.isInteger(e) && e >= BACK && e < p.size * 4);

const isPort = (p, port) => Number.isInteger(port) && port >= 0 && port < p.size * 4;

const validState = (p, s) => Array.isArray(s?.marks) && s.marks.length === p.size * p.size && s.marks.every(v => v === 0 || v === 1 || v === 2)
    && Array.isArray(s.fired) && s.fired.every(port => isPort(p, port)) && Array.isArray(s.wrong);

export const ballsOf = (state) => state.marks.map((v, i) => (v === 1 ? i : -1)).filter(i => i >= 0);

// 打った光線で結果が分かっている端（打った端と、その出口）
export function knownPorts(puzzle, state) {
    const known = new Set();
    for (const port of state.fired) {
        known.add(port);
        if (puzzle.ends[port] >= 0) known.add(puzzle.ends[port]);
    }
    return known;
}

const matches = (puzzle, balls) => balls.length === puzzle.balls && endsOf(puzzle.size, balls).every((e, i) => e === puzzle.ends[i]);

const cache = new Map();
function solutionOf(puzzle) {
    const key = `${puzzle.size}:${puzzle.balls}:${puzzle.ends.join(',')}`;
    if (!cache.has(key)) {
        if (cache.size > 20) cache.delete(cache.keys().next().value);
        cache.set(key, countSolutions(puzzle, 1).solution);
    }
    return cache.get(key);
}

// 打った光線だけで分かること。調べ切れなければ null
function deduce(puzzle, fired) {
    if (!fired.length) return null;
    const leaves = [];
    const complete = search(puzzle.size, puzzle.balls, puzzle.ends, fired, (found, free, rest) => {
        if (rest === 0 || free.length >= rest) leaves.push({ found, free: rest ? free : [], rest });
        return leaves.length < HINT_LEAVES;
    }, 40000);
    if (!complete || !leaves.length) return null;
    // 必ず玉があるマス・どの置き方でも玉がないマス
    const sure = leaves[0].found.filter(cell => leaves.every(l => l.found.includes(cell)));
    const maybe = new Set(leaves.flatMap(l => [...l.found, ...l.free]));
    return { sure, maybe, leaves };
}

// 次に打つ端：残りの置き方が分かれば、結果がいちばん分かれる端。分からなければ、盤をまんべんなく通る順
function nextPort(puzzle, state, found) {
    const known = knownPorts(puzzle, state);
    const rest = puzzle.ends.map((_, i) => i).filter(port => !known.has(port));
    if (!rest.length) return null;
    const n = puzzle.size;
    if (found && found.leaves.length > 1) {
        const layouts = found.leaves.slice(0, 150).map(l => endsOf(n, [...l.found, ...l.free.slice(0, l.rest)]));
        const score = (port) => {
            const counts = new Map();
            layouts.forEach(ends => counts.set(ends[port], (counts.get(ends[port]) ?? 0) + 1));
            return [...counts.values()].reduce((s, c) => s + c * c, 0);
        };
        return rest.reduce((best, port) => (score(port) < score(best) ? port : best), rest[0]);
    }
    const order = [1, 6, 3, 4, 0, 7, 2, 5].filter(i => i < n).flatMap(i => [3 * n + i, i, n + i, 2 * n + i]);
    return order.find(port => rest.includes(port)) ?? rest[0];
}

const raySearch = {
    id: 'ray-search',
    name: 'ブラックボックス',
    rules: [
        '盤の中に玉が隠れています。端のボタンから光線を打ち、返ってくる結果から、玉の場所をすべて当てます。玉の数は、難しさで決まります。',
        '光線の進む先のマスに玉があると「吸収」されます。玉のななめ手前では、玉から離れる向きに直角に曲がります。左右の両方のななめ前に玉があると、来た道を戻ります。吸収は、曲がるより先に起こります。',
        '入り口のすぐ横のマスに玉があると、盤に入れずに「反射」します。入った端から出てきたときも「反射」です。別の端から出たら、入り口と出口に同じ番号が付きます。',
        '玉の印を置いたら「答え合わせ」を押します。打った光線が少ないほどよい記録です。外れた答え合わせは、光線5本ぶんになります。打った光線は取り消せないので、待ったや最初からはありません。'
    ],
    controls: '端のボタンで光線を打ちます。盤のマスは、押すたびに ● 玉 → × ないと思う → 空き と切り替わります。',
    controlsShort: '端で光線、マスで ● と ×',
    answerNote: '全部の端の結果に合う置き方は、1つだけの問題を出します。',
    hintTarget: '次に分かるマスか、打つとよい端',
    noUndo: true, // 遊び方に、待った・やり直しの説明を出さない
    difficulties: { easy: '8×8・玉3個', normal: '8×8・玉4個', hard: '8×8・玉5個' },
    cpuSecondsPerStep: 9,
    examples,

    records: {
        storageKey: 'rays',
        key: (puzzle) => `b${puzzle.balls}`,
        metrics: [{ id: 'rays', label: '光線の数（外れは＋5）' }],
        measure: (puzzle, state) => [state.fired.length + MISS_COST * state.wrong.length]
    },

    generate,

    solve(puzzle, limit = 2) {
        const { count, solution } = countSolutions(puzzle, limit);
        if (!solution) return { count, solution: null };
        const marks = Array(puzzle.size * puzzle.size).fill(0);
        solution.forEach(cell => { marks[cell] = 1; });
        return { count, solution: { marks, fired: [], wrong: [], done: true } };
    },

    initialState: (puzzle) => ({ marks: Array(puzzle.size * puzzle.size).fill(0), fired: [], wrong: [], done: false }),

    applyInput(puzzle, state, input) {
        if (state.done) return state;
        if (input?.type === 'fire') {
            if (!isPort(puzzle, input.port) || knownPorts(puzzle, state).has(input.port)) return state;
            return { ...state, fired: [...state.fired, input.port] };
        }
        if (input?.type === 'mark') {
            const { cell, value } = input;
            if (!Number.isInteger(cell) || cell < 0 || cell >= state.marks.length || ![0, 1, 2].includes(value) || state.marks[cell] === value) return state;
            return { ...state, marks: state.marks.map((v, i) => (i === cell ? value : v)) };
        }
        if (input?.type === 'answer') {
            const balls = ballsOf(state);
            if (balls.length !== puzzle.balls) return state;
            if (matches(puzzle, balls)) return { ...state, done: true };
            const key = balls.join(',');
            return state.wrong.includes(key) ? state : { ...state, wrong: [...state.wrong, key] };
        }
        return state;
    },

    check(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state)) return { solved: false, errors: [] };
        return { solved: state.done === true && matches(puzzle, ballsOf(state)), errors: [] };
    },

    // 次の一手：違う印を直す → 打った光線で決まる玉を置く → 答え合わせ → 次の光線
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !validState(puzzle, state) || raySearch.check(puzzle, state).solved) return null;
        const answer = solutionOf(puzzle);
        if (!answer) return null;
        const n = puzzle.size;
        const mark = (cell, value, message, extra = {}) => ({ input: { type: 'mark', cell, value }, cells: [cell], message, ...extra });
        const wrong = state.marks.findIndex((v, i) => (v === 1 && !answer.includes(i)) || (v === 2 && answer.includes(i)));
        if (wrong >= 0) return mark(wrong, 0, `${cellName(n, wrong)}の印は違います。消しましょう`, { answerOnly: true });
        const found = deduce(puzzle, state.fired);
        const balls = ballsOf(state);
        const sure = found?.sure.find(cell => !balls.includes(cell));
        if (sure !== undefined) return mark(sure, 1, `打った光線の結果に合う置き方では、${cellName(n, sure)}に必ず玉があります`);
        const settled = found && found.leaves.length === 1;
        if (balls.length === puzzle.balls && (settled || nextPort(puzzle, state, found) === null)) {
            return { input: { type: 'answer' }, cells: balls, message: '打った光線に合う置き方は、これだけです。答え合わせをしましょう' };
        }
        const port = nextPort(puzzle, state, found);
        if (port !== null) return { input: { type: 'fire', port }, cells: [PORT_BASE + port], message: `${portName(n, port)}から光線を打つと、手がかりが増えます` };
        const rest = answer.find(cell => !balls.includes(cell));
        return mark(rest, 1, `${cellName(n, rest)}に玉があります`, { answerOnly: true });
    },

    randomInput(puzzle, state, random) {
        const r = random();
        if (r < 0.3) return { type: 'fire', port: randomInt(random, puzzle.size * 4) };
        if (r < 0.95) return { type: 'mark', cell: randomInt(random, puzzle.size * puzzle.size), value: randomInt(random, 3) };
        return { type: 'answer' };
    },

    render
};

export { SPECS };
export default raySearch;
