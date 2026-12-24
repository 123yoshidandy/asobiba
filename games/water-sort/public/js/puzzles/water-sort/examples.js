/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 */

const puzzle = { tubes: ['abab', 'baba', ''], best: 7 };

export default [
    {
        puzzle, state: { moves: '' }, highlight: [0, 2], size: [150, 150], rule: 1,
        caption: 'びんを押して選び、移す先を押します。いちばん上の色水が移ります。'
    },
    {
        puzzle: { tubes: ['aabb', 'aab', 'b'], best: 3 }, state: { moves: '' }, highlight: [0, 2], size: [150, 150], rule: 1,
        caption: '上に同じ色が続いていれば、まとめて移ります。'
    },
    {
        puzzle, state: { moves: '' }, highlight: [0, 1], size: [150, 150], rule: 2, verdict: 'ng',
        caption: 'いっぱいのびんや、上の色がちがうびんには、移せません。'
    },
    {
        puzzle: { tubes: ['aaaa', 'bbbb', ''], best: 1 }, state: { moves: '' }, size: [150, 150], rule: 3, verdict: 'ok', solved: true,
        caption: '全部のびんが1色ずつにそろえば、クリアです。'
    }
];
