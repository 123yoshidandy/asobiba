/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 和の読み方・和が合わない・同じ数字・完成を見せる
 */

// 3×3：左上は黒、上の行に下向きの和（4・6）、左の列に右向きの和（3・7）。白いマスは 4・5・7・8
const GRID = { width: 3, height: 3, clues: [[0, 0], [4, 0], [6, 0], [0, 3], null, null, [0, 7], null, null] };
const NO_NOTES = new Array(9).fill(0);

// 白いマス 4・5・7・8 に書く数字（0 は空き）
const valuesOf = (a, b, c, d) => ({ values: [0, 0, 0, 0, a, b, 0, c, d], notes: NO_NOTES });

export default [
    {
        puzzle: GRID, state: valuesOf(1, 2, 0, 0), rule: 0, verdict: 'ok', highlight: [4, 5],
        caption: '黒いマスの斜線の右上の 3 は、右へ続く2マスの和。1＋2 で3です。'
    },
    {
        puzzle: GRID, state: valuesOf(1, 3, 0, 0), rule: 0, verdict: 'ng',
        caption: '1＋3 は 4 なので、和の 3 に合いません（数字が赤くなります）。'
    },
    {
        puzzle: GRID, state: valuesOf(2, 0, 2, 0), rule: 1, verdict: 'ng',
        caption: '下へ続く和の 4 を 2＋2 にはできません。同じ数字は使えないので、1 と 3 です。'
    },
    {
        puzzle: GRID, state: valuesOf(1, 2, 3, 4), rule: 1, verdict: 'ok', solved: true,
        caption: 'たても横も、すべての和が合うと完成です。'
    }
];
