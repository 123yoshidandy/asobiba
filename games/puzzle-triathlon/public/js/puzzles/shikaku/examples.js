// games/shikaku からコピーしたファイル。ここでは直さず、games/shikaku で直してから同期する
/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 長方形の切り方・数字が2つ・大きさが合わない・数字がない・完成を見せる
 */

// 4×4（マスは左上から 0〜15）。長方形は [上, 左, 下, 右]（行・列の番号で、下と右も含む）
const GRID = { width: 4, height: 4, clues: [[3, 2], [5, 4], [10, 6], [12, 4]] };
const SQUARE = [0, 0, 1, 1];
const TOP = [0, 2, 0, 3];
const RIGHT = [1, 2, 3, 3];
const BOTTOM = [2, 0, 3, 1];

export default [
    {
        puzzle: GRID, state: { rects: [SQUARE, TOP] }, rule: 0, verdict: 'ok',
        caption: 'マスの線にそって、長方形（正方形も）で囲んで切り分けます。'
    },
    {
        puzzle: GRID, state: { rects: [[0, 0, 1, 3]] }, rule: 1, verdict: 'ng',
        caption: '1つの長方形に、数字が2つ入るのはだめです（枠が赤くなります）。'
    },
    {
        puzzle: GRID, state: { rects: [SQUARE, TOP, [2, 0, 3, 0]] }, rule: 1, verdict: 'ng',
        caption: '数字が 4 なのに 2マスしかないので、だめです。'
    },
    {
        puzzle: GRID, state: { rects: [[0, 0, 0, 1]] }, rule: 1, verdict: 'ng',
        caption: '数字の入っていない長方形も作れません。'
    },
    {
        puzzle: GRID, state: { rects: [SQUARE, TOP, RIGHT, BOTTOM] }, rule: 1, verdict: 'ok', solved: true,
        caption: 'どの長方形も、数字がちょうど1つで、その数のマスになると完成です。'
    }
];
