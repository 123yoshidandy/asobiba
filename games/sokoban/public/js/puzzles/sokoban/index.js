/**
 * 倉庫番
 * 荷物を押して（引けない）、全部の荷物を置き場に運ぶ。問題・状態・入力の形は logic.js の先頭
 * 「霧の中で解く」は、同じ面を周りだけ見える盤で解く（fog.js。記録は分ける）
 * ステージは自作で、難しさごとに12面（stages.js。逆算で作り、解けることをテストで確かめている）。シードは、その難しさの何面目かを決める
 * puzzle-kit には、この12面×3を「ステージ」（stages）として渡す（面を選ぶ・順に進む）。手数・押した数の最少は records で渡す
 * 解は何通りもあるので、solve の count は「運べるか」（1 か 0）。check は「全部の荷物が置き場に乗ったか」で判定する
 * ヒントは、今の盤から運びきれる手順を探して、その最初の1手を出す。運びきれない盤（行き詰まり）では、何手戻せば運べるかを伝える
 */

import { DIR_KEYS, validPuzzle, boardInfo, playedState, step, boxesDone, solveFrom, solveState, undoCountToSolvable } from './logic.js';
import { render } from './render.js';
import examples from './examples.js';
import STAGES from './stages.js';
import { FOG_BASE, isFogSeed, loadFog } from './fog.js';
import { randomInt, createSeed } from '../../random.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];
const DIR_NAMES = { u: '上', d: '下', l: '左', r: '右' };

// 難しさの説明（荷物の数は、ステージから数える）
const boxRange = (difficulty) => {
    const counts = STAGES[difficulty].map(rows => rows.join('').replace(/[^$*]/g, '').length);
    const [low, high] = [Math.min(...counts), Math.max(...counts)];
    return `荷物 ${low === high ? low : `${low}〜${high}`}個・${STAGES[difficulty].length}面`;
};

// puzzle-kit のステージ：難しさごとに並べる（シード = その難しさの何面目か - 1）。霧の面は、記録の一覧に出すために後ろに足す
const STAGE_LIST = DIFFICULTY_IDS.flatMap(difficulty => [
    ...STAGES[difficulty].map((_, seed) => ({ difficulty, seed })),
    ...STAGES[difficulty].map((_, i) => ({ difficulty, seed: FOG_BASE + i, label: `霧の面${i + 1}` }))
]);

const lastFogFace = {}; // 霧で続けて同じ面にならないように覚える

const sokoban = {
    id: 'sokoban',
    name: '倉庫番',
    rules: [
        '荷物を押して、すべての荷物を置き場（床の丸い印）に運ぶパズルです。自分（人の形）は上下左右に1マスずつ動き、荷物に向かって動くと、その荷物を押します。',
        '荷物は押すだけで、引くことはできません。荷物の先が壁や別の荷物のときは、押せません（荷物を2つ続けて押すこともできません）。',
        '荷物を壁のすみなどに押しこむと、もう動かせなくなります。行きづまったら、「待った」で戻すか、「最初から」でやり直します。',
        '全部の荷物が置き場に乗ればクリアです。手数（動いた回数）と、押した数が盤の下に出ます。同じステージは、少ない手で運ぶほど良い記録です。',
        'タイトルの「見え方」で「霧の中」を選ぶと、自分の周り2マス（5×5）だけが見えます。一度見た壁と床は薄く残りますが、荷物と置き場は見えている間だけです。手数と押した数は霧の面として別に覚え、解いた時間は最短に数えません。オンラインは、いつも全部見えます。'
    ],
    controls: '盤をなぞる（スワイプ）か、盤の下の矢印ボタンで動きます。盤をタップすると、その向きに1マス動きます。パソコンでは、矢印キーでも動きます。',
    controlsShort: 'スワイプか矢印ボタンで動く',
    retry: true,
    answerNote: 'どの問題も必ず解けます。解き方は、何通りもあることがあります。',
    difficulties: Object.fromEntries(DIFFICULTY_IDS.map(id => [id, boxRange(id)])),
    // CPU が1手（ヒント1つ分：1マス動く）にかける秒数の目安（ふつうの強さ）
    cpuSecondsPerStep: 1.8,
    // 遊び方の図（examples.js）
    examples,

    // ステージ（面を選ぶ・順に進む）。puzzle-kit の「ステージ」の遊びになる
    stages: STAGE_LIST,

    // 追加の記録欄：クリアした面ごとの、手数・押した数の最少（保存は sokoban.best。[手数, 押した数]。昔から同じ形）
    records: {
        storageKey: 'best',
        key: (puzzle) => (puzzle.fog ? 'fog:' : '') + puzzle.rows.join('/'),
        metrics: [{ id: 'steps', label: '手数' }, { id: 'pushes', label: '押した数' }],
        measure(puzzle, state) {
            const now = playedState(puzzle, state);
            return now ? [now.steps, now.pushes] : [];
        }
    },

    // シードで出る面の番号（0 から）。puzzle-kit が、同じ面が続かないように選び直すのに使う
    problemKey: (seed, difficulty) => Math.abs(Math.trunc(Number(seed) || 0)) % (STAGES[difficulty] ?? STAGES.normal).length,

    // フリーの「はじめる」「もう1問」：霧を選んでいれば、霧の面のシードを返す（全部見えるときは null で、今まで通り）
    pickSeed(difficulty) {
        if (!loadFog()) return null;
        const total = (STAGES[difficulty] ?? STAGES.normal).length;
        let face = createSeed() % total;
        if (face === lastFogFace[difficulty]) face = (face + 1) % total;
        lastFogFace[difficulty] = face;
        return FOG_BASE + face;
    },

    // シードで、その難しさのステージを1つ選ぶ（同じシードなら同じステージ）
    generate(seed, difficulty) {
        const list = STAGES[difficulty] ?? STAGES.normal;
        const index = sokoban.problemKey(seed, difficulty);
        const puzzle = { stage: index + 1, total: list.length, rows: list[index].slice() };
        return isFogSeed(seed) ? { ...puzzle, fog: true, level: difficulty } : puzzle;
    },

    // 運べる手順を答えにする（解は何通りもあるので、count は 1 か 0）
    solve(puzzle) {
        if (!validPuzzle(puzzle)) return { count: 0, solution: null };
        const info = boardInfo(puzzle);
        const result = solveFrom(puzzle, info.boxes, info.player);
        if (result.status !== 'solved') return { count: 0, solution: null };
        return { count: 1, solution: { moves: result.moves } };
    },

    initialState: () => ({ moves: '' }),

    applyInput(puzzle, state, input) {
        const now = playedState(puzzle, state);
        if (!now || !input || typeof input !== 'object') return state;
        // 直前の手を取り消す（ヒントが、行きづまりから戻すのに使う）
        if (input.back === true) return state.moves ? { moves: state.moves.slice(0, -1) } : state;
        if (typeof input.dir !== 'string' || !DIR_KEYS.includes(input.dir)) return state;
        const info = boardInfo(puzzle);
        if (boxesDone(info, now.boxes)) return state;
        if (!step(info, now.boxes, now.player, input.dir)) return state;
        return { moves: state.moves + input.dir };
    },

    // 解けたか（全部の荷物が置き場に乗ったか）。まちがいというものはないので、errors は常に空
    check(puzzle, state) {
        const now = playedState(puzzle, state);
        return { solved: Boolean(now) && boxesDone(boardInfo(puzzle), now.boxes), errors: [] };
    },

    // 次の一手：今の盤から運びきれる手順の、最初の1手。運びきれない盤では、1手戻す
    hint(puzzle, state) {
        const now = playedState(puzzle, state);
        if (!now) return null;
        const info = boardInfo(puzzle);
        if (boxesDone(info, now.boxes)) return null;
        const result = solveState(puzzle, now);
        if (result.status === 'solved' && result.moves) {
            const dir = result.moves[0];
            const moved = step(info, now.boxes, now.player, dir);
            const to = info.next[dir][now.player];
            return {
                input: { dir },
                cells: [now.player, to],
                message: `${DIR_NAMES[dir]}へ${moved?.pushed ? '進んで荷物を押します' : '進みます'}。あと ${result.moves.length} 手（押すのは ${result.pushes} 回）で、全部運べます`
            };
        }
        if (!state.moves) return null;
        const reason = result.status === 'dead' ? 'ここからは、全部を運べません' : 'ここから運びきる道は、見つかりません';
        const count = undoCountToSolvable(puzzle, state);
        const advice = count ? `「待った」で${count}手戻すと運べます` : '「待った」で戻りましょう';
        return { input: { back: true }, cells: [now.player], message: `${reason}。${advice}` };
    },

    // 試験用：でたらめな1手（動ける向きがなければ、1手戻す）
    randomInput(puzzle, state, random) {
        const now = playedState(puzzle, state);
        if (now) {
            const info = boardInfo(puzzle);
            const open = DIR_KEYS.filter(key => step(info, now.boxes, now.player, key));
            if (open.length) return { dir: open[randomInt(random, open.length)] };
        }
        return { back: true };
    },

    render
};

export default sokoban;
