/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 */

// 大駒は上の真ん中。左下に空きがある
const puzzle = { rows: ['VBBV', 'VBBV', 'SS..', 'VHHV', 'V..V'], best: 20 };

export default [
    {
        puzzle, state: { moves: '' }, size: [130, 160], rule: 0,
        caption: 'いちばん大きな駒を、下の真ん中の出口まで運びます。'
    },
    {
        puzzle, state: { moves: '' }, highlight: [9, 10, 11], size: [130, 160], rule: 1,
        caption: '駒は、空いているマスへすべらせます。'
    },
    {
        puzzle, state: { moves: '' }, highlight: [1, 2, 5, 6], size: [130, 160], rule: 1, verdict: 'ng',
        caption: '空きがそろわないと、大きな駒は動けません。ほかの駒を飛びこえることもできません。'
    },
    {
        puzzle: { rows: ['VSSV', 'V..V', 'HHHH', '.BB.', 'SBBS'], best: 1 }, state: { moves: '' }, size: [130, 160], rule: 3,
        caption: '大駒が下の真ん中の2マス×2段に着けば、クリアです。'
    }
];
