/**
 * 時計ソリティア
 * 札を全部表にして並べ、次にめくる札を自分で選ぶ（運だけで決まらないようにした決まり）
 * 問題・状態・入力の形は logic.js の先頭。選びきれる配りだけを出す。順は何通りもあるので、solve の count は「解ける」か（1 か 0）
 */

import { CENTER, validPuzzle, playedState, applyMove, canFinish, remainingOf, total, rankOf, suitOf } from './logic.js';
import { render, cardName, placeName } from './render.js';
import examples from './examples.js';
import { createRandom, randomInt, shuffle } from '../../random.js';

const SUITS_OF = { easy: 2, normal: 3, hard: 4 };
const TRIES = 200;

function solveFrom(puzzle, state) {
    let now = playedState(puzzle, state);
    if (!now || !canFinish(puzzle, now)) return null;
    let moves = state.moves;
    while (moves.length < total(puzzle)) {
        const next = remainingOf(puzzle, now, now.at).find(({ i }) => canFinish(puzzle, playedState(puzzle, { moves: moves + i })));
        if (!next) return null;
        moves += next.i;
        now = playedState(puzzle, { moves });
    }
    return { moves };
}

const clock = {
    id: 'clock-solitaire',
    name: '時計ソリティア',
    rules: [
        '札を時計の形に並べます。1〜12時の場所は A〜Q、真ん中は K の場所です。札は全部表向きです。',
        'まず真ん中の山から1枚選びます。次は、選んだ札の番号の場所の山から1枚選びます（3 なら3時、Q なら12時、K なら真ん中）。これをくり返します。',
        '全部の札を選べたらクリアです。次の場所の山に札がないのに、ほかに札が残っていると行きづまります。',
        'コツは、真ん中へ戻る K を使い切る前に、ほかの場所の札をなくすことです。行きづまったら「待った」で戻せます。'
    ],
    controls: '下に並ぶ「今の山」の札を押して選びます。時計の中の、光っている山の札を押しても選べます。',
    controlsShort: '今の山から札を1枚選ぶ',
    hintTarget: '次に選ぶ札',
    answerNote: 'どの配りも、全部選びきれる順があります。順は何通りもあることがあります。',
    difficulties: { easy: '26枚（各番号2枚）', normal: '39枚（各番号3枚）', hard: '52枚（各番号4枚）' },
    cpuSecondsPerStep: 3,
    examples,

    generate(seed, difficulty) {
        const suits = SUITS_OF[difficulty] ?? SUITS_OF.normal;
        const random = createRandom(seed);
        const cards = Array.from({ length: suits * 13 }, (_, i) => i);
        const empty = { used: new Array(13).fill(0), at: CENTER, count: 0 };
        let puzzle = null;
        for (let i = 0; i < TRIES; i++) {
            const mixed = shuffle(cards.slice(), random);
            puzzle = { piles: Array.from({ length: 13 }, (_, p) => mixed.slice(p * suits, (p + 1) * suits)) };
            if (canFinish(puzzle, empty)) break;
        }
        return puzzle;
    },

    solve(puzzle) {
        const solution = validPuzzle(puzzle) ? solveFrom(puzzle, { moves: '' }) : null;
        return { count: solution ? 1 : 0, solution };
    },

    initialState: () => ({ moves: '' }),
    applyInput: applyMove,

    check(puzzle, state) {
        const now = playedState(puzzle, state);
        return { solved: Boolean(now) && now.count === total(puzzle), errors: [] };
    },

    hint(puzzle, state) {
        const now = playedState(puzzle, state);
        if (!now || now.count === total(puzzle)) return null;
        if (canFinish(puzzle, now)) {
            const next = remainingOf(puzzle, now, now.at).find(({ i }) => canFinish(puzzle, playedState(puzzle, { moves: state.moves + i })));
            if (next) {
                const rank = rankOf(next.card);
                return { input: { pick: next.i }, cells: [next.card], message: `${cardName(suitOf(next.card), rank)} を選びます。次は${placeName(rank)}の山です` };
            }
        }
        if (!state.moves) return null;
        return { input: { back: true }, cells: [], message: 'ここからは、全部は選びきれません。「待った」で戻りましょう' };
    },

    // 試験用：でたらめな1手（選べる札がなければ、1手戻す）
    randomInput(puzzle, state, random) {
        const now = playedState(puzzle, state);
        const open = now ? remainingOf(puzzle, now, now.at) : [];
        return open.length ? { pick: open[randomInt(random, open.length)].i } : { back: true };
    },

    render
};

export default clock;
