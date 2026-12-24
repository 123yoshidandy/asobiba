/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 札は 0〜12 が ♠、13〜25 が ♥、39〜51 が ♣
 */

const SIZE = [160, 150];
const puzzle = (columns) => ({ ranks: 8, columns, down: columns.map(() => 0) });
const start = { moves: '' };

export default [
    {
        puzzle: puzzle([[0], [13], [26], [39]]), state: start, size: SIZE, rule: 0,
        highlight: ['c0', 'f0'], caption: 'A から順に、マークごとの組札へ積みます。'
    },
    {
        puzzle: puzzle([[0, 45, 16, 2], [20]]), state: start, size: SIZE, rule: 1,
        highlight: ['c45', 't1'], caption: '黒い ♣7 は、赤い ♥8 の上へ。上の ♥4・♠3 は、番号がそろっていなくても、いっしょに動きます。'
    },
    {
        puzzle: puzzle([[3, 17, 39], [5]]), state: start, size: SIZE, rule: 2,
        highlight: ['c17', 't1'], caption: '赤い ♥5 は、黒い ♠6 の上へ。乗っている ♣A もいっしょに動きます。'
    },
    {
        puzzle: puzzle([[3, 4], [5]]), state: start, size: SIZE, rule: 2, verdict: 'ng',
        highlight: ['c4', 't1'], caption: '♠5 は、同じ黒の ♠6 の上には置けません。'
    }
];
