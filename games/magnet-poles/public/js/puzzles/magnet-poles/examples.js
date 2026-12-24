// 遊び方の図（横2×縦2の小さな盤。板は左右に2枚）
const board = (rows, cols) => ({ width: 2, height: 2, pairs: [1, 0, 3, 2], rows, cols });
const free = [[-1, -1], [-1, -1]];
const size = [150, 150];

export const examples = [
    { puzzle: board(free, free), state: { values: [1, 2, 3, 3] }, rule: 0, verdict: 'ok', size, caption: '上の板は磁石（左が＋、右が−）、下の板は磁石なし（×）です。' },
    { puzzle: board(free, free), state: { values: [1, 2, 1, 2] }, rule: 1, verdict: 'ng', size, caption: '＋と＋が縦に隣り合っています（−と−も）。' },
    { puzzle: board(free, free), state: { values: [1, 2, 2, 1] }, rule: 1, verdict: 'ok', size, caption: '下の板の向きを逆にすると、同じ極は隣り合いません。' },
    { puzzle: board([[1, 1], [0, 0]], [[1, 0], [0, 1]]), state: { values: [1, 2, 3, 3] }, rule: 2, verdict: 'ok', size, caption: '上と左は＋の数、下と右は−の数。数のとおりに入っています。' }
];
