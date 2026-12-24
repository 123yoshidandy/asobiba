/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 */

const SIZE = [150, 130];
const flat = { tiles: [[0, 0, 0, 0], [2, 0, 0, 0], [4, 0, 0, 0]] };
const stacked = { tiles: [[0, 0, 0, 1], [1, 1, 1, 0], [4, 0, 0, 0], [6, 0, 0, 0], [2, 4, 0, 1], [6, 4, 0, 1]] };

export default [
    {
        puzzle: stacked, state: { moves: '' }, highlight: [1], size: SIZE, rule: 0,
        caption: '上に重なっていない札だけを取れます。下の暗い札は、上の札を取ってからです。'
    },
    {
        puzzle: flat, state: { moves: '0001' }, highlight: [2], size: SIZE, rule: 1,
        caption: '取った札は置き場に入ります。同じ絵の3枚目を取ります。'
    },
    {
        puzzle: flat, state: { moves: '000102' }, size: SIZE, rule: 1, verdict: 'ok', solved: true,
        caption: '3枚そろうと消えて、全部取り切ればクリアです。'
    },
    {
        puzzle: { tiles: [[0, 0, 0, 0], [2, 0, 0, 1], [4, 0, 0, 2], [6, 0, 0, 3], [0, 2, 0, 4], [2, 2, 0, 5], [4, 2, 0, 6], [6, 2, 0, 0]] },
        state: { moves: '00010203040506' }, size: SIZE, rule: 2, verdict: 'ng',
        caption: '置き場が7枚でいっぱいになると、もう取れません。'
    }
];
