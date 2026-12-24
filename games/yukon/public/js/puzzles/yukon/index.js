/**
 * ユーコン（番号がそろっていなくても、まとめて動かせるソリティア）
 * 問題・状態・入力の形は logic.js の先頭。配りはシードから作り、解き手で解けることを確かめたものだけを出す
 * 解き方は何通りもあるので、solve の count は「解ける」か（1 か 0）
 */

import { validPuzzle, playedState, startBoard, applyMove, isDone, canMove, solveBoard, nextMove, encodeMove, suitOf, rankOf, variantSeed, variantOfSeed } from './logic.js';
import { render, cardName } from './render.js';
import examples from './examples.js';
import { createRandom, randomInt, shuffle } from '../../random.js';

// sizes：列ごとの枚数、hidden：列ごとの伏せ札の数
const LEVELS = {
    easy: { ranks: 8, sizes: [6, 6, 7, 7, 6], hidden: [0, 0, 0, 0, 0] },
    normal: { ranks: 13, sizes: [1, 6, 7, 8, 9, 10, 11], hidden: [0, 0, 0, 0, 0, 0, 0] },
    hard: { ranks: 13, sizes: [1, 6, 7, 8, 9, 10, 11], hidden: [0, 1, 2, 3, 4, 5, 6] }
};
const TRIES = 40; // 解ける配りを引き直す回数の上限
// ロシアンの伏せ札ありは解ける配りが1割弱なので、多く引き直す
const RUSSIAN_TRIES = 300;

function deal(random, level) {
    const cards = shuffle(Array.from({ length: level.ranks * 4 }, (_, i) => Math.floor(i / level.ranks) * 13 + (i % level.ranks)), random);
    let at = 0;
    return { ranks: level.ranks, columns: level.sizes.map(n => cards.slice(at, (at += n))), down: level.hidden.slice() };
}

const yukon = {
    id: 'yukon',
    name: 'ユーコン',
    rules: [
        '列の札を全部、上の組札へ積むソリティアです。組札は、マーク（♠♥♦♣）ごとに A から順に積みます。',
        '表の札は、上に何枚乗っていても、まとめて動かせます。乗っている札の番号は、そろっていなくてかまいません。',
        '動かす先は、色（赤・黒）が違って、番号が1つ大きい札の上です。空いた列には K（やさしいでは 8）から置けます。',
        '行きづまったら、「待った」で何度でも戻せます。どの配りも、解けることを確かめてあります。',
        '重ね方を「ロシアン」にすると、ロシアン・ソリティアになります。札を重ねられるのは、色ではなく、同じマークで番号が1つ大きい札の上だけです。ほかの決まりは同じです。'
    ],
    variants: {
        label: '重ね方',
        options: [{ id: 'standard', label: 'ユーコン' }, { id: 'russian', label: 'ロシアン' }],
        seed: variantSeed,
        of: variantOfSeed
    },
    controls: '動かしたい札を押してから、移す先の列を押します。いちばん上の札は、もう一度押すか組札を押すと、組札へ積みます。',
    controlsShort: '札を押す→移す先を押す',
    hintTarget: '次に動かす札と移し先',
    retry: true,
    answerNote: 'どの配りも解けます。解き方は、何通りもあることがあります。',
    difficulties: { easy: 'A〜8・5列・全部表', normal: '52枚・7列・全部表', hard: '52枚・7列・伏せ札あり' },
    cpuSecondsPerStep: 1.5,
    examples,

    records: {
        storageKey: 'best',
        key: (puzzle) => puzzle.columns.map(c => c.join('.')).join('/') + `:${puzzle.down.join('')}${puzzle.suit ? ':r' : ''}`,
        metrics: [{ id: 'moves', label: '手数' }],
        measure(puzzle, state) {
            const now = playedState(puzzle, state);
            return now ? [now.count] : [];
        }
    },

    generate(seed, difficulty) {
        const level = LEVELS[difficulty] ?? LEVELS.normal;
        const random = createRandom(seed);
        const russian = variantOfSeed(seed) === 'russian';
        let puzzle = null;
        for (let i = 0; i < (russian ? RUSSIAN_TRIES : TRIES); i++) {
            puzzle = russian ? { ...deal(random, level), suit: true } : deal(random, level);
            if (solveBoard(puzzle, startBoard(puzzle)).status === 'solved') break;
        }
        return puzzle;
    },

    solve(puzzle) {
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        const result = solveBoard(puzzle, startBoard(puzzle));
        if (result.status !== 'solved') return { count: 0, solution: null };
        return { count: 1, solution: { moves: result.moves.map(encodeMove).join('') } };
    },

    initialState: () => ({ moves: '' }),
    applyInput: applyMove,

    check(puzzle, state) {
        const now = playedState(puzzle, state);
        return { solved: Boolean(now) && isDone(now), errors: [] };
    },

    hint(puzzle, state) {
        const now = playedState(puzzle, state);
        if (!now || isDone(now)) return null;
        const result = nextMove(puzzle, now);
        if (result.status === 'solved') {
            const [from, index, to] = result.move;
            if (!canMove(puzzle, now, from, index, to)) return null;
            const card = now.columns[from][index];
            const place = to === 'f' ? '組札へ積みます' : `左から${to + 1}列目へ動かします`;
            return { input: { from, index, to }, cells: [`c${card}`, to === 'f' ? `f${suitOf(card)}` : `t${to}`], message: `${cardName(suitOf(card), rankOf(card))} を${place}` };
        }
        if (!state.moves) return null;
        const reason = result.status === 'dead' ? 'ここからは、そろえられません' : 'ここからそろえる道は、見つかりません';
        return { input: { back: true }, cells: [], message: `${reason}。「待った」で戻りましょう` };
    },

    // 試験用：でたらめな1手（できなければ、1手戻す）
    randomInput(puzzle, state, random) {
        const now = playedState(puzzle, state);
        const open = [];
        now?.columns.forEach((column, from) => column.forEach((_, index) => {
            for (const to of [...now.columns.keys(), 'f']) if (canMove(puzzle, now, from, index, to)) open.push({ from, index, to });
        }));
        return open.length ? open[randomInt(random, open.length)] : { back: true };
    },

    render
};

export default yukon;
