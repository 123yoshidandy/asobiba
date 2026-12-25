/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 札は 1〜12 が ♠、14〜25 が ♥、-1 はすき間
 */

const SIZE = [170, 90];
const start = { moves: '' };
const puzzle = (cells) => ({ ranks: 5, cells });

export default [
    {
        puzzle: puzzle([1, 2, 3, 4, -1, 14, 15, 16, 17, -1]), state: start, size: SIZE, rule: 0, verdict: 'ok', solved: true,
        caption: 'どの段も同じマークで 2 から順に並び、最後が空けば上がりです（小さな例）。'
    },
    {
        puzzle: puzzle([14, -1, 3, 2, 4, 1, 16, 15, -1, 17]), state: start, size: SIZE, rule: 1,
        highlight: ['c15', 't1'], caption: '♥2 の後ろのすき間へは、♥3 を送ります。'
    },
    {
        puzzle: puzzle([-1, 16, 3, 2, 4, 14, 1, 15, -1, 17]), state: start, size: SIZE, rule: 1,
        highlight: ['c1', 't0'], caption: '先頭のすき間へは、どの 2 でも送れます。'
    },
    {
        puzzle: puzzle([1, 2, 3, 4, -1, 14, -1, 16, 17, 15]), state: start, size: SIZE, rule: 2, verdict: 'ng',
        highlight: ['t4'], caption: 'いちばん大きい札（この例は 5）の後ろのすき間（×）には、何も送れません。'
    }
];
