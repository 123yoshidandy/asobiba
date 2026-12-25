/**
 * ギャップス（モンタナ）。すき間へ札を送り、4段を同じマークの 2 から順にそろえるソリティア
 * 問題・状態・入力の形は logic.js の先頭。配りは、上がれることを確かめた番号（deals.js）から選ぶ
 * 解き方は何通りもあるので、solve の count は「上がれる」か（1 か 0）
 */

import { MAX_REDEALS, GAP, validPuzzle, deal, canMove, playedState, applyMove, isDone, autoMoves, findPlan, nextMove, encodeMove, rankOf, suitOf } from './logic.js';
import { render, cardName } from './render.js';
import examples from './examples.js';
import DEALS from './deals.js';
import { createRandom, randomInt } from '../../random.js';

const RANKS = { easy: 7, normal: 13, hard: 13 };
const levelOf = (difficulty) => (DEALS[difficulty] ? difficulty : 'normal');
const indexOfDeal = (seed, difficulty) => (seed >>> 0) % DEALS[levelOf(difficulty)].length;

const montanaGaps = {
    id: 'montana-gaps',
    name: 'すきま送り',
    rules: [
        '札を横4段（縦長の画面では縦4列）に配り、A を抜きます。抜いた跡の4か所が、すき間です。どの段も、同じマークで 2 から順に K（やさしいでは 7）まで並べ、最後の1マスを空ければ上がりです。',
        'すき間には、すぐ前（左どなり。縦の画面では上どなり）の札と同じマークで、1つ大きい札を送れます。段の先頭のすき間には、どのマークの 2 でも送れます。',
        'K（やさしいでは 7）のすぐ後ろと、すき間のすぐ後ろには、何も送れません。4か所ともそうなると、手詰まりです。',
        '配り直しは2回まで、いつでもできます。先頭の 2 から順にそろった札はそのまま残り、ほかの札を混ぜて、そろった並びのすぐ後ろを1つ空けて配り直します。',
        '行きづまったら、「待った」で何度でも戻せます。どの配りも、上がれることを確かめてあります。そろえるだけになったら、「残りを自動で」で終わらせられます。'
    ],
    controls: '送りたい札を押すと、入るすき間へ動きます。すき間を押して、そこへ入る札を送ることもできます。',
    controlsShort: '札かすき間を押して送る',
    hintTarget: '次に送る札とすき間（または配り直し）',
    retry: true,
    answerNote: 'どの配りも上がれます。上がり方は、何通りもあることがあります。',
    difficulties: { easy: '2〜7の24枚', normal: '52枚・直さず上がれる', hard: '52枚・配り直しが鍵' },
    cpuSecondsPerStep: 2,
    examples,

    problemKey: indexOfDeal,

    records: {
        storageKey: 'best',
        key: (puzzle) => puzzle.cells.map(c => c.toString(36)).join('.'),
        metrics: [{ id: 'moves', label: '手数' }],
        measure(puzzle, state) {
            const now = playedState(puzzle, state);
            return now ? [now.count] : [];
        }
    },

    generate(seed, difficulty) {
        const level = levelOf(difficulty);
        return deal(DEALS[level][indexOfDeal(seed, level)], RANKS[level]);
    },

    solve(puzzle) {
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        const plan = findPlan(puzzle.ranks, puzzle.cells, 0);
        return plan ? { count: 1, solution: { moves: plan.map(encodeMove).join('') } } : { count: 0, solution: null };
    },

    initialState: () => ({ moves: '' }),
    applyInput: applyMove,

    check(puzzle, state) {
        const now = playedState(puzzle, state);
        return { solved: Boolean(now) && isDone(puzzle.ranks, now.cells), errors: [] };
    },

    hint(puzzle, state) {
        const now = playedState(puzzle, state);
        if (!now || isDone(puzzle.ranks, now.cells)) return null;
        const move = nextMove(puzzle.ranks, now.cells, now.used);
        if (!move) {
            if (!state.moves) return null;
            return { input: { back: true }, cells: [], message: 'ここから上がる道は、見つかりません。「待った」で戻りましょう' };
        }
        if (move.redeal) return { input: { redeal: true }, cells: ['redeal'], message: 'ここで配り直すと、先へ進めます' };
        const card = now.cells[move.from];
        const name = cardName(card);
        const message = move.to % puzzle.ranks === 0
            ? `${name} を、空いた段の先頭へ送ります`
            : `${name} を、${cardName(now.cells[move.to - 1])} のすぐ後ろのすき間へ送ります`;
        return { input: move, cells: [`c${card}`, `t${move.to}`], message };
    },

    // 試験用：でたらめな1手（できなければ、1手戻す）
    randomInput(puzzle, state, random) {
        const now = playedState(puzzle, state);
        if (!now) return { back: true };
        const open = [];
        now.cells.forEach((value, to) => {
            if (value !== GAP) return;
            now.cells.forEach((card, from) => {
                if (card !== GAP && canMove(puzzle.ranks, now.cells, from, to)) open.push({ from, to });
            });
        });
        if (now.used < MAX_REDEALS && randomInt(random, 8) === 0) return { redeal: true };
        return open.length ? open[randomInt(random, open.length)] : { back: true };
    },

    render
};

export default montanaGaps;
