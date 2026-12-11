// games/numberlink からコピーしたファイル。ここでは直さず、games/numberlink で直してから同期する
/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 同じ数字をつなぐ・交わる線・通っていないマス・完成を見せる
 */

// 4×4（マスは左上から 0〜15）。答えの線：1 は左の列、2 は上の行から右の列、3 は真ん中をくねる
const GRID = { width: 4, height: 4, ends: [[0, 12], [1, 15], [5, 14]] };
const ONE = [0, 4, 8, 12];
const TWO = [1, 2, 3, 7, 11, 15];
const THREE = [5, 6, 10, 9, 13, 14];

export default [
    {
        puzzle: GRID, state: { paths: [ONE, [], []] }, rule: 0, verdict: 'ok',
        caption: '1 と 1 のように、同じ数字どうしを、たて・よこの線でつなぎます。'
    },
    {
        puzzle: { width: 3, height: 3, ends: [[3, 5], [1, 7]] }, state: { paths: [[3, 4, 5], [1, 4, 7]] },
        size: [96, 96], rule: 1, verdict: 'ng',
        caption: '線どうしは交われません（線が赤くなります）。'
    },
    {
        puzzle: GRID, state: { paths: [ONE, TWO, [5, 9, 13, 14]] }, rule: 1, verdict: 'ng', highlight: [6, 10],
        caption: 'つながっていても、線の通らないマスが残るとまだ完成ではありません。'
    },
    {
        puzzle: GRID, state: { paths: [ONE, TWO, THREE] }, rule: 1, verdict: 'ok', solved: true,
        caption: 'すべての数字がつながり、すべてのマスに線が通ると完成です。'
    }
];
