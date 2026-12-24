// 遊び方の図。三角は 1〜4（黒い角が 左上・右上・右下・左下）、5 は白
const board = (width, height, cells = new Array(width * height).fill(-2)) => ({ width, height, cells });
const size = [130, 130];

export const examples = [
    { puzzle: board(2, 2), state: { values: [1, 2, 4, 3] }, rule: 1, verdict: 'ok', size, caption: '4つの三角で、白が斜めの正方形になりました。' },
    { puzzle: board(2, 2), state: { values: [5, 5, 5, 5] }, rule: 1, verdict: 'ok', size, caption: 'まっすぐな正方形も、もちろんよい形です。' },
    { puzzle: board(2, 2), state: { values: [1, 5, 5, 5] }, rule: 1, verdict: 'ng', size, caption: '三角が1つだけだと、白にとがった角ができます。' },
    { puzzle: board(3, 1, [-2, 1, -2]), state: { values: [5, 0, 5] }, rule: 2, verdict: 'ng', size: [150, 60], caption: '数字 1 なのに、となりに三角がありません。' },
    { puzzle: board(3, 1, [-2, 0, -2]), state: { values: [5, 0, 5] }, rule: 2, verdict: 'ok', size: [150, 60], caption: '数字 0 のとなりには三角を置きません。' }
];
