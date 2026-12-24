/** 遊び方の図：0〜1 の小さな例（2列3行の3牌） */

const SIZE = [90, 130];

// 2列3行の区切り：0 右(0-1)・1 下(0-2)・2 下(1-3)・3 右(2-3)・4 下(2-4)・5 下(3-5)・6 右(4-5)
function board(cells, on, crosses = []) {
    const edges = Array(7).fill(0);
    on.forEach(e => { edges[e] = 1; });
    crosses.forEach(e => { edges[e] = 2; });
    return { puzzle: { n: 1, cells }, state: { edges } };
}

const CELLS = [0, 0, 0, 1, 1, 1];

export default [
    { ...board(CELLS, [0, 3, 6]), size: SIZE, rule: 0, verdict: 'ok', solved: true, caption: 'どのマスも、ちょうど1つの牌に入っています。' },
    { ...board(CELLS, [0]), size: SIZE, rule: 0, verdict: 'ng', caption: '牌に入らないマスが残っています。' },
    { ...board(CELLS, [2, 4]), size: SIZE, rule: 1, verdict: 'ng', caption: '「0-1」の牌が2つあります。' },
    { ...board(CELLS, [0], [1]), size: SIZE, rule: 1, caption: '×は「ここでは区切らない」という自分のための印です。' }
];
