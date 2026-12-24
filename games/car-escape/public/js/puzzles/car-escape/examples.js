/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 */

// 赤い車（0番）の前を、縦の車がふさいでいる
const puzzle = { cars: [[2, 1, 2, 0], [1, 3, 2, 1], [0, 0, 3, 0]], best: 2 };

export default [
    {
        puzzle, state: { moves: '' }, size: [160, 150], rule: 0,
        caption: '赤い車を、右のはしの出口から出します。'
    },
    {
        puzzle, state: { moves: '' }, highlight: [9, 15, 21], size: [160, 150], rule: 1,
        caption: '縦の車は上下に、横の車は左右に動きます。じゃまな車をどかします。'
    },
    {
        puzzle, state: { moves: '' }, highlight: [15], size: [160, 150], rule: 1, verdict: 'ng',
        caption: 'ほかの車を飛びこえて進むことはできません。'
    },
    {
        puzzle, state: { moves: '1304' }, size: [160, 150], rule: 3, verdict: 'ok', solved: true,
        caption: '道があけば、赤い車を出口まで1手で動かせます。'
    }
];
