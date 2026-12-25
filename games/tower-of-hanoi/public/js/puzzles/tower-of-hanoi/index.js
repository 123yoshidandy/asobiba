/**
 * ハノイの塔
 * 問題・状態・入力の形は logic.js の先頭。杭に積んだ円盤を、1回に1枚ずつ動かして、左の杭から右の杭へ全部移せばクリア
 * 難しさは、杭の数と円盤の数で決まる（やさしい 3本・3〜5枚 / ふつう 3本・6〜10枚 / むずかしい 4本杭（Reve's puzzle）・5〜10枚）。円盤の数はシードで決まる
 * 円盤の数を選んで遊ぶ「ステージ」（3〜10枚）を、難しさごとに出す（シード 0, 1, … が、小さい枚数から順に1枚ずつ増える）
 * 解は何通りもある（4本杭は特に）ので、solve の count は「移せるか」（1 か 0）。check は「全部が右の杭に移ったか」で判定する
 * 最少手数は、手数の自己ベスト（records）と、盤の下の「最少」「★」に使う。ヒントは、今の盤から最少で移せる手順の、最初の1手
 */

import { PLAN, variantSeed, variantOfSeed, pegName, generate, validPuzzle, stacksAfter, startStacks, isGoal, canMove, legalMoves, nextMove, movesLeft, solutionFrom } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import { randomInt } from '../../random.js';

const validMove = (move) => Array.isArray(move) && move.length === 2 && move.every(Number.isInteger);
const validState = (state) => Array.isArray(state?.moves) && state.moves.every(validMove);

// 今の盤（puzzle か state がおかしい・反則の手があれば null）
const stacksNow = (puzzle, state) => (validPuzzle(puzzle) && validState(state) ? stacksAfter(puzzle, state.moves) : null);

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];
// ステージ：難しさごとに、円盤の数の小さい順（シード = 小さい方から数えた枚数の差）
const STAGE_LIST = DIFFICULTY_IDS.flatMap(difficulty => {
    const { min, max } = PLAN[difficulty];
    return Array.from({ length: max - min + 1 }, (_, seed) => ({ difficulty, seed, label: `${min + seed}枚` }));
});

const towerOfHanoi = {
    id: 'tower-of-hanoi',
    name: 'ハノイの塔',
    rules: [
        '左の杭に、大きさのちがう円盤が、大きいものを下にして積んであります。これを全部、右の杭に移すのがゴールです。',
        '動かせるのは、1回に1枚、杭のいちばん上の円盤だけです。小さい円盤の上に、大きい円盤を置くことはできません。',
        '円盤が n 枚なら、3本の杭での最少手数は 2^n − 1 手です（3枚で7手、10枚で1023手）。最少との差で ★ が決まります（最少なら ★3つ、最少の1.5倍までなら ★2つ、それより多いと ★1つ）。',
        'むずかしいは、杭が4本の「4本杭（Reve\'s puzzle）」です。空き杭が1本増えるので、同じ枚数でも最少手数がぐっと減ります。タイトル画面の「枚数」で、円盤の数を選んで遊べます（「おまかせ」なら、問題ごとに変わります）。',
        '「盤」でも遊び方を選べます。4本：どの難しさも4本杭です。となり：円盤は、となりの杭へしか移せません（左と右の間は、まん中を通ります）。3本杭の最少手数は 3^n − 1 手に増えるので、円盤は少なめです。むずかしいは4本杭です。',
        '磁石：円盤に赤と青の面があり、動かすたびに裏返ります。左の杭は赤、右の杭は青の面が上になるときだけ置けます。中の杭は色がなく、空ならどちらでも、円盤の上には同じ色の円盤だけ置けます。円盤の大小の決まりは同じで、円盤は少なめです。むずかしいは4本杭（中の2本が色なし）です。'
    ],
    controls: '動かす円盤のある杭を押して、移す先の杭を押します（円盤をなぞって、移す先の杭で離してもよい）。',
    controlsShort: '杭を押して、移す先の杭を押す',
    retry: true,
    retryRecords: true, // 枚数が同じなら問題も同じなので、解き直しも手数の記録に数える
    answerNote: 'どの問題も必ず解けます。解き方は、何通りもあることがあります。',
    difficulties: { easy: '円盤が少ない', normal: '円盤が多い', hard: '4本杭' },
    // CPU が1手（ヒント1つ分：円盤を1枚動かす）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 0.35,
    variants: {
        label: '盤',
        options: [{ id: 'standard', label: 'ふつう' }, { id: 'four', label: '4本' }, { id: 'adjacent', label: 'となり' }, { id: 'magnetic', label: '磁石' }],
        seed: variantSeed,
        of: variantOfSeed
    },
    // 遊び方の図（examples.js）
    examples,

    // ステージ：円盤の数を選んで遊ぶ（3〜10枚）。puzzle-kit の「ステージ」の遊びになる
    stages: STAGE_LIST,

    // 追加の記録欄：手数の自己ベスト（杭の数と円盤の数ごと）
    records: {
        storageKey: 'bestMoves',
        key: (puzzle) => `${puzzle.pegs}${puzzle.adjacent ? 'a' : ''}${puzzle.magnetic ? 'm' : ''}:${puzzle.discs}`, // 「となり」「磁石」は別の鍵
        metrics: [{ id: 'moves', label: '手数' }],
        measure: (puzzle, state) => [validState(state) ? state.moves.length : 0]
    },

    generate,

    // 最少の手順を答えにする（解は何通りもあるので、count は 1 か 0）
    solve(puzzle) {
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        return { count: 1, solution: { moves: solutionFrom(puzzle, startStacks(puzzle)) } };
    },

    initialState: () => ({ moves: [] }),

    applyInput(puzzle, state, input) {
        const stacks = stacksNow(puzzle, state);
        if (!stacks || !input || typeof input !== 'object') return state;
        const { from, to } = input;
        if (!canMove(stacks, from, to, puzzle)) return state;
        return { moves: [...state.moves, [from, to]] };
    },

    // 全部の円盤が右の杭に移ったか。まちがいというものはないので、errors は常に空
    check(puzzle, state) {
        const stacks = stacksNow(puzzle, state);
        return { solved: Boolean(stacks) && isGoal(puzzle, stacks), errors: [] };
    },

    // 次の一手：今の盤から最少で移せる手順の、最初の1手（動かす杭と、移す先の杭が光る）
    hint(puzzle, state) {
        const stacks = stacksNow(puzzle, state);
        if (!stacks || isGoal(puzzle, stacks)) return null;
        const move = nextMove(puzzle, stacks);
        if (!move) return null;
        return {
            input: { from: move.from, to: move.to },
            cells: [move.from, move.to],
            message: `${pegName(puzzle, move.from)}の杭の円盤を、${pegName(puzzle, move.to)}の杭へ。最少で、あと ${movesLeft(puzzle, stacks)} 手で移せます`
        };
    },

    // 試験用：でたらめな1手
    randomInput(puzzle, state, random) {
        const stacks = stacksNow(puzzle, state);
        const moves = stacks ? legalMoves(stacks, puzzle) : [];
        if (!moves.length) return { from: 0, to: 1 };
        const { from, to } = moves[randomInt(random, moves.length)];
        return { from, to };
    },

    render
};

export default towerOfHanoi;
