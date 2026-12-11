// games/nurikabe からコピーしたファイル。ここでは直さず、games/nurikabe で直してから同期する
/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 島の大きさ・大きすぎる島・数字が2つの島・2×2 の壁・完成を見せる
 */

import { EMPTY, WALL, DOT } from './logic.js';

// 4×4 の問題（マスは左上から 0〜15。2・1・3 の島）
const GRID = { width: 4, height: 4, numbers: [2, 0, 0, 1, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0] };

// 1行ずつの文字から状態を作る（# 壁・o 島の印・. 空き。数字のマスは . のまま）
const cellsOf = (...rows) => ({ cells: rows.join('').split('').map(ch => ({ '#': WALL, o: DOT })[ch] ?? EMPTY) });

export default [
    {
        puzzle: GRID, state: cellsOf('.o#.', '##..', '....', '....'), rule: 0, verdict: 'ok',
        caption: '数字の 2：塗らないマス（島）が2マス。まわりを壁で囲みます。'
    },
    {
        puzzle: GRID, state: cellsOf('....', '...o', '....', '....'), rule: 0, verdict: 'ng',
        caption: '数字の 1 の島が2マスになっているので、だめです。'
    },
    {
        puzzle: GRID, state: cellsOf('.o..', '.o..', '....', '....'), rule: 0, verdict: 'ng',
        caption: '2 と 3 が同じ島に入っています。数字は1つの島に1つだけ。'
    },
    {
        puzzle: GRID, state: cellsOf('..#.', '####', '#.##', '....'), rule: 1, verdict: 'ng',
        caption: '壁が 2×2 にかたまっているので、だめです。'
    },
    {
        puzzle: GRID, state: cellsOf('.o#.', '####', '#.o#', '#o##'), rule: 1, verdict: 'ok', solved: true,
        caption: '島の大きさが数字と合い、壁がすべてつながり、2×2 のかたまりがなければ完成です。'
    }
];
