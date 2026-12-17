/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 4×4 の盤で、ブロックの数字・同じブロックの重なり・斜めでも隣りあう同じ数字・決め手・完成を見せる
 * 盤のブロックは、A={0,1,2,4}（4マス）・B={3,5,6,7,11}（5マス）・C={8,9,10}（3マス）・D={12,13,14,15}（4マス）。答えは下の SOLUTION
 */

const SIZE = [168, 168];
const BLOCKS = [0, 0, 0, 1, 0, 1, 1, 1, 2, 2, 2, 1, 3, 3, 3, 3];
const SOLUTION = [1, 2, 4, 3, 3, 5, 1, 2, 1, 2, 3, 4, 3, 4, 1, 2];

// はじめからある数字（cell → 数字）と、入れた数字を書いて、問題と状態を作る
function board({ givens = {}, put = {} }) {
    const g = Array.from({ length: 16 }, (_, i) => givens[i] ?? 0);
    const values = g.map((v, i) => put[i] ?? v);
    return { puzzle: { size: 4, blocks: BLOCKS, givens: g }, state: { values } };
}

export default [
    {
        ...board({ givens: { 5: 5 }, put: { 8: 1, 9: 2, 10: 3 } }), size: SIZE, rule: 0, verdict: 'ok', highlight: [8, 9, 10],
        caption: '太い線で囲まれたかたまりが「ブロック」です。光っている3マスのブロックには 1・2・3 が、4マスのブロックには 1〜4 が、5マスのブロックには 1〜5 が、1つずつ入ります。'
    },
    {
        ...board({ givens: { 5: 5 }, put: { 0: 1, 2: 1 } }), size: SIZE, rule: 0, verdict: 'ng',
        caption: '同じブロックに、同じ数字を2つ入れてはいけません。左上のブロックに 1 が2つあるので、「！」が付きます。'
    },
    {
        ...board({ givens: { 5: 5 }, put: { 4: 2, 9: 2 } }), size: SIZE, rule: 1, verdict: 'ng',
        caption: 'ななめでも、となりあうマスに同じ数字はだめです。左から1列目の 2 と、そのとなりの列の 2 は、ななめにとなりあっています（まわりの8マスが「となり」です）。'
    },
    {
        ...board({ givens: { 5: 5 }, put: { 0: 1, 8: 1 } }), size: SIZE, rule: 1, verdict: 'ok',
        caption: '1マスでもはなれていれば、同じ数字を置けます。左の列の上と下の 1 は、まわりの8マスに入っていないので大丈夫です。'
    },
    {
        ...board({ givens: { 0: 1, 1: 2, 4: 3, 5: 5 } }), size: SIZE, rule: 2, verdict: 'ok', highlight: [2],
        caption: '決め手の1つです。左上の4マスのブロックには、1・2・3 がもう入っています。のこりの光っているマスは 4 です。'
    },
    {
        ...board({ givens: { 0: 1, 5: 5, 10: 3, 14: 1 }, put: Object.fromEntries(SOLUTION.map((v, i) => [i, v])) }), size: SIZE, rule: 3, verdict: 'ok', solved: true,
        caption: 'どのブロックも 1〜n が1つずつで、となりあうマスに同じ数字がなければ完成です。'
    }
];
