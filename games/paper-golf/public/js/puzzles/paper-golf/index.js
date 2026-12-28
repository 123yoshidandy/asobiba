/**
 * ヘルゴルフ
 * すべての玉を、打つたびに1ずつ短くなる打ち方で、別々の穴に入れる。問題・状態の形は logic.js の先頭
 */
import { generate, search, parse, moves, trace, between, SPECS } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const inGrid = (c, n) => Number.isInteger(c) && c >= 0 && c < n;
const validPuzzle = (p) => Number.isInteger(p?.width) && Number.isInteger(p?.height) && p.width > 0 && p.height > 0 && p.width * p.height <= 144
    && Array.isArray(p.balls) && p.balls.every(b => inGrid(b?.cell, p.width * p.height) && Number.isInteger(b.strokes) && b.strokes >= 1)
    && Array.isArray(p.holes) && Array.isArray(p.water);

const cache = new Map();
function solutionOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!cache.has(key)) {
        if (cache.size > 20) cache.delete(cache.keys().next().value);
        cache.set(key, search(puzzle, 1).solutions[0] ?? null);
    }
    return cache.get(key);
}

const empty = (puzzle) => ({ paths: puzzle.balls.map(() => []) });
const sizeLabel = (d) => `${SPECS[d].width}×${SPECS[d].height}・玉${SPECS[d].balls}個`;
const where = (puzzle, c) => `上から${Math.floor(c / puzzle.width) + 1}行目・左から${(c % puzzle.width) + 1}列目`;

const paperGolf = {
    id: 'paper-golf',
    name: 'ヘルゴルフ',
    rules: [
        '玉を打って、すべての玉を穴に入れます。1つの穴に入る玉は1つで、穴はすべて埋まります。玉は縦か横にまっすぐ進み、1打目は書かれた数字と同じマス数です。',
        '打つたびに、進むマス数は1ずつ減ります（3なら、3マス、2マス、1マス）。穴でちょうど止まれば入ります。使い切る前に入ってもかまいません。',
        '線は、ほかの線と重なったり交わったりできません。ほかの玉や穴の上は通れません。池のマスは飛び越せますが、止まれません。盤の外へは打てません。',
        '玉の数字は、次の1打で進むマス数です。0になる前に、穴で止まるようにします。'
    ],
    controls: '玉を押して選ぶと、打てる先に丸が出ます。丸を押すと打ちます。選んでいる玉をもう一度押すと、1打戻します。',
    controlsShort: '玉を押し、丸を押して打つ',
    difficulties: { easy: sizeLabel('easy'), normal: sizeLabel('normal'), hard: sizeLabel('hard') },
    cpuSecondsPerStep: 7,
    hintTarget: '次に打つ先',
    examples,

    generate,

    solve(puzzle, limit = 2) {
        const { count, solutions } = search(puzzle, limit);
        return { count, solution: solutions[0] ? { paths: solutions[0] } : null };
    },

    initialState: empty,

    applyInput(puzzle, state, input) {
        const ball = input?.ball;
        if (!inGrid(ball, puzzle.balls.length)) return state;
        const path = state.paths[ball];
        if (input.type === 'back') {
            if (!inGrid(input.keep, path.length)) return state;
            return { paths: state.paths.map((p, i) => (i === ball ? p.slice(0, input.keep) : p)) };
        }
        if (input.type !== 'go') return state;
        const info = parse(puzzle);
        const used = trace(info, state);
        if (!used || !moves(info, ball, path, used).includes(input.cell)) return state;
        return { paths: state.paths.map((p, i) => (i === ball ? [...p, input.cell] : p)) };
    },

    check(puzzle, state) {
        const no = { solved: false, errors: [] };
        if (!validPuzzle(puzzle)) return no;
        const info = parse(puzzle);
        const used = trace(info, state);
        if (!used) return no;
        const errors = [];
        let sunk = 0;
        state.paths.forEach((path, i) => {
            const at = path.at(-1) ?? puzzle.balls[i].cell;
            if (path.length && info.hole[at]) sunk++;
            else if (!moves(info, i, path, used).length) errors.push(at);
        });
        // 2つの玉が同じ穴には入らない（線が重ならないので、起きない）
        return { solved: sunk === puzzle.balls.length, errors };
    },

    // 次の一手：答えと違う打ちがあれば戻し、なければ次の1打を示す
    hint(puzzle, state) {
        if (!validPuzzle(puzzle) || !trace(parse(puzzle), state) || paperGolf.check(puzzle, state).solved) return null;
        const answer = solutionOf(puzzle);
        if (!answer) return null;
        for (let ball = 0; ball < answer.length; ball++) {
            const path = state.paths[ball];
            const keep = path.findIndex((c, k) => c !== answer[ball][k]);
            if (keep < 0) continue;
            const info = parse(puzzle);
            const from = keep ? path[keep - 1] : puzzle.balls[ball].cell;
            return { input: { type: 'back', ball, keep }, cells: between(info, from, path[keep]), message: 'この打ちは答えと合いません。戻しましょう' };
        }
        const ball = answer.findIndex((a, i) => state.paths[i].length < a.length);
        if (ball < 0) return null;
        const cell = answer[ball][state.paths[ball].length];
        return { answerOnly: true, input: { type: 'go', ball, cell }, cells: [state.paths[ball].at(-1) ?? puzzle.balls[ball].cell, cell], message: `光る玉を、${where(puzzle, cell)}へ打ちます` };
    },

    randomInput(puzzle, state, random) {
        const info = parse(puzzle);
        const ball = randomInt(random, puzzle.balls.length);
        const to = moves(info, ball, state.paths[ball], trace(info, state) ?? []);
        if (to.length && random() < 0.8) return { type: 'go', ball, cell: to[randomInt(random, to.length)] };
        return { type: 'back', ball, keep: Math.max(0, state.paths[ball].length - 1) };
    },

    render
};

export default paperGolf;
