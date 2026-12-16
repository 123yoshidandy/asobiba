/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 4×4 の盤で、最初から入っている色・白がちぎれる・黒がちぎれる・2×2 が同じ色・完成を見せる
 */

import { UNK, WHITE, BLACK } from './logic.js';

const SIZE = [150, 150];

// 4×4 の問題：左上と、まん中の右下が白、まん中の左上と、右下のすみが黒（マスは左上から 0〜15）
const PUZZLE = { size: 4, grid: [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2] };

// 1行ずつの文字から状態を作る（o 白・# 黒・. 空き。ヒントのマスは何を書いても無視される）
const marksOf = (...rows) => ({ marks: rows.join('').split('').map(ch => ({ o: WHITE, '#': BLACK })[ch] ?? UNK) });

export default [
    {
        puzzle: PUZZLE, state: marksOf('....', '....', '....', '....'), size: SIZE, rule: 0,
        caption: '輪（○・●）のあるマスは、最初から白か黒が入っていて、動かせません。ほかのマスを、白か黒に塗ります。'
    },
    {
        puzzle: PUZZLE, state: marksOf('oooo', '####', 'ooo#', '####'), size: SIZE, rule: 1, verdict: 'ng',
        caption: '黒の列が、白を上と下に分けてしまいました。白は全部つながっていなければだめです。つながれない白に「！」が付きます。'
    },
    {
        puzzle: PUZZLE, state: marksOf('....', '....', '...o', '..o.'), size: SIZE, rule: 2, verdict: 'ng',
        caption: '右下の黒が、白に囲まれて、ほかの黒とつながれません。黒も全部つながっていなければだめです。'
    },
    {
        puzzle: PUZZLE, state: marksOf('....', '....', 'oo..', 'oo..'), size: SIZE, rule: 3, verdict: 'ng',
        caption: '白が 2×2 にかたまっています。2×2 の4マスが、全部同じ色になってはいけません（黒でも同じです）。'
    },
    {
        puzzle: PUZZLE, state: marksOf('ooo#', 'o###', 'ooo#', 'o###'), size: SIZE, rule: 3, verdict: 'ok', solved: true,
        caption: '白も黒も、それぞれ全部つながり、2×2 が同じ色になっているところもなければ完成です。'
    }
];
