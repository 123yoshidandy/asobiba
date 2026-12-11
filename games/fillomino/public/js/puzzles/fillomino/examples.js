/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 4×4（数字 1〜4）で、かたまりの大きさ・完成したかたまりのとなり・大きすぎる・広がれない・広がれるマスが1つだけ・完成を見せる
 * 完成の盤（答え）：
 *   2 2 3 3
 *   1 4 4 3
 *   3 4 4 1
 *   3 3 2 2
 */

const SIZE = [176, 176];
const ANSWER = [2, 2, 3, 3, 1, 4, 4, 3, 3, 4, 4, 1, 3, 3, 2, 2];

// ヒント（マス → 数字）と、自分で入れた数字（マス → 数字）を書いて、問題と状態を作る
function board({ hints = {}, filled = {}, max = 4 }) {
    const grid = Array.from({ length: 16 }, (_, i) => hints[i] ?? 0);
    return { puzzle: { size: 4, max, grid }, state: { cells: grid.map((g, i) => g || filled[i] || 0) } };
}

const HINTS = { 3: 3, 5: 4, 8: 3, 15: 2 };

export default [
    {
        ...board({ hints: HINTS, filled: { 2: 3, 7: 3 } }), size: SIZE, rule: 0, verdict: 'ok', highlight: [2, 3, 7],
        caption: '同じ数字がつながったかたまりの大きさが、数字と同じになります。右上の 3 に、3 を2つつなげて、ちょうど3マス。完成したかたまりは、薄く色が付きます。'
    },
    {
        ...board({ hints: { 4: 1 } }), size: SIZE, rule: 0, verdict: 'ok', highlight: [0, 5, 8],
        caption: '1 は、1マスだけのかたまりです。まわりの3マスは 1 になれません（なると、1 が2マスにつながってしまいます）。'
    },
    {
        ...board({ hints: HINTS, filled: { 2: 3, 6: 3, 7: 3 } }), size: SIZE, rule: 2, verdict: 'ng',
        caption: '3 を4つつなげると、3 のかたまりが4マスになって、大きすぎます。となりあう同じ数字は、1つのかたまりになります。'
    },
    {
        ...board({ hints: { 12: 3 }, filled: { 8: 2, 13: 1 } }), size: SIZE, rule: 2, verdict: 'ng',
        caption: '左下の 3 は、まわりを別の数字でふさがれて、もう広がれません。3マスになれないので、どこかを直します。'
    },
    {
        ...board({ hints: { 0: 2, 1: 0 }, filled: { 1: 1 } }), size: SIZE, rule: 3, verdict: 'ok', highlight: [0, 4],
        caption: '左上の 2 は、右が 1 でふさがれていて、広がれるのは下のマスだけです。だから、下のマスも 2 になります。ヒントは、こういう手を教えてくれます。'
    },
    {
        ...board({ hints: HINTS, filled: Object.fromEntries(ANSWER.map((v, i) => [i, v])) }), size: SIZE, rule: 3, verdict: 'ok', solved: true,
        caption: '全部のマスが埋まって、どのかたまりも数字と同じ大きさになれば完成です。'
    }
];
