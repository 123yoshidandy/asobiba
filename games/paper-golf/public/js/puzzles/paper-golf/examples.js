/** 遊び方の図 */
const p = (balls, holes, water = []) => ({ width: 4, height: 3, balls, holes, water });
const state = (...paths) => ({ paths });

export default [
    { puzzle: p([{ cell: 0, strokes: 3 }], [3]), state: state([]), caption: '玉の数字は、次の1打で進むマスの数です。旗が穴です。', rule: 0 },
    { puzzle: p([{ cell: 0, strokes: 3 }], [3]), state: state([3]), caption: '3マス先の穴に入りました。', verdict: 'ok', rule: 0, solved: true },
    { puzzle: p([{ cell: 0, strokes: 3 }], [2]), state: state([3]), caption: '穴の上は、通り過ぎられません。ちょうど止まる必要があります。', verdict: 'ng', rule: 2 },
    { puzzle: p([{ cell: 0, strokes: 3 }], [11]), state: state([3, 11]), caption: '3マス打ったあと、2マスで穴に入りました。', verdict: 'ok', rule: 1, solved: true },
    { puzzle: p([{ cell: 0, strokes: 2 }], [6], [1]), state: state([2, 6]), caption: '池（波）のマスは飛び越せますが、止まれません。線どうしは重ねられません。', verdict: 'ok', rule: 2, solved: true }
];
