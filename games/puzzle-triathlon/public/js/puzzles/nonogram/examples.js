// games/nonogram からコピーしたファイル。ここでは直さず、games/nonogram で直してから同期する
/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 5×5 のハートの絵を1つ使い、数字の読み方・まちがい・× の印・完成を見せる
 */

import { EMPTY, FILLED, CROSS } from './logic.js';

// ハートの絵（# 塗る）の数字
const HEART = { width: 5, height: 5, rows: [[1, 1], [5], [5], [3], [1]], cols: [[2], [4], [4], [4], [2]] };

// 1行ずつの文字（# 塗る・x ×・. 空き）から状態を作る
const cellsOf = (...rows) => ({ cells: rows.join('').split('').map(ch => ({ '#': FILLED, x: CROSS })[ch] ?? EMPTY) });
const SIZE = [150, 150];

export default [
    {
        puzzle: HEART, size: SIZE, rule: 0, verdict: 'ok', highlight: [0, 1, 2, 3, 4],
        state: cellsOf('.#.#.', '.....', '.....', '.....', '.....'),
        caption: 'いちばん上の行の「1 1」：1マス塗り、1マス以上あけて、また1マス塗ります。'
    },
    {
        puzzle: HEART, size: SIZE, rule: 0, verdict: 'ng',
        state: cellsOf('##...', '.....', '.....', '.....', '.....'),
        caption: '「1 1」なのに2マス続けて塗ると、数字に合いません（数字が赤くなります）。'
    },
    {
        puzzle: HEART, size: SIZE, rule: 1, verdict: 'ok',
        state: cellsOf('x...x', '#####', '#####', 'x...x', 'x...x'),
        caption: '「5」の行は全部塗ります。左右の「2」の列から、塗らないマスもわかります。× を付けておきましょう。'
    },
    {
        puzzle: HEART, size: SIZE, rule: 1, verdict: 'ok', solved: true,
        state: cellsOf('x#x#x', '#####', '#####', 'x###x', 'xx#xx'),
        caption: 'すべての行と列が数字のとおりになると完成。絵が浮かびます。'
    },
    {
        puzzle: { ...HEART, rows: [[1, 1], [0], [5], [0], [1]], hidden: true }, size: SIZE, rule: 3, verdict: 'ok',
        state: cellsOf('.....', '#####', '.....', '.###.', '.....'),
        caption: '「？」も塊が1つあるしるしです。長さは、交わる列の数字から決まります。'
    }
];
