// games/tents からコピーしたファイル。ここでは直さず、games/tents で直してから同期する
/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 木ととなりのテント・ななめは組めない・テントどうしが触れる・数字・完成を見せる
 */

import { EMPTY, TENT, GRASS } from './logic.js';

// 1行ずつの文字から、問題と状態を作る（T 木・A テント・g 芝生・. 空き）。外の数字は、解いた形 solution の行・列のテントの数
function board(rows, solution = rows) {
    const width = rows[0].length;
    const chars = rows.join('').split('');
    const answer = solution.join('').split('');
    const count = (cells) => cells.filter(cell => answer[cell] === 'A').length;
    return {
        puzzle: {
            width, height: rows.length,
            trees: chars.flatMap((ch, cell) => (ch === 'T' ? [cell] : [])),
            rows: rows.map((_, r) => count(Array.from({ length: width }, (_, c) => r * width + c))),
            cols: Array.from({ length: width }, (_, c) => count(rows.map((_, r) => r * width + c)))
        },
        state: { cells: chars.map(ch => ({ A: TENT, g: GRASS })[ch] ?? EMPTY) }
    };
}

// 4×4 の問題の答え
const SOLUTION = ['AT..', '...A', '...T', 'TA..'];

export default [
    {
        ...board(['AT..', '....', '...T', 'T...'], SOLUTION), rule: 0, verdict: 'ok',
        caption: '木の上下左右のどれかに、その木のテントを1つ張ります。'
    },
    {
        ...board(['A..', '.T.', '...']), size: [100, 100], rule: 0, verdict: 'ng',
        caption: 'ななめは「となり」ではありません。木と組めないのでだめです。'
    },
    {
        ...board(['TA.', '..A', '..T']), size: [100, 100], rule: 1, verdict: 'ng',
        caption: 'テントどうしは、ななめでもくっつけられません。'
    },
    {
        ...board(['ATgg', '....', '...T', 'T...'], SOLUTION), rule: 1, verdict: 'ok', highlight: [0, 1, 2, 3],
        caption: '外の数字は、その行・列のテントの数。上の行は「1」なので、残りのマスは芝生（印）です。'
    },
    {
        ...board(SOLUTION), rule: 1, verdict: 'ok', solved: true,
        caption: 'どの木にも自分のテントがあり、数字も合うと完成です。'
    }
];
