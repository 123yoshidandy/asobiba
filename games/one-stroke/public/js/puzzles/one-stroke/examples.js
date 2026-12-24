// 遊び方の図（ルールの例の小さな盤面）
// 四角と対角線1本の図：点は 0 1 / 2 3
const puzzle = { width: 2, height: 2, edges: [[0, 1], [0, 2], [0, 3], [1, 3], [2, 3]] };

export default [
    { puzzle, state: { paths: [[0, 1, 3, 2, 0, 3]] }, caption: 'すべての線を1回ずつ通ると完成です。', verdict: 'ok', solved: true, rule: 0 },
    { puzzle, state: { paths: [[1, 0, 2, 3, 1]] }, caption: '引けない線が残ると、完成になりません。', verdict: 'ng', rule: 0 },
    { puzzle, state: { paths: [[0, 1, 3, 0]] }, caption: '点は何回通ってもかまいません。', rule: 1 },
    { puzzle, state: { paths: [[0]] }, caption: '線が3本出ている左上か右下から始めます。', highlight: [0, 3], rule: 2 }
];
