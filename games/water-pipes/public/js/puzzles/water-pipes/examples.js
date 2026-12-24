// 遊び方の図（ルールの例の小さな盤面）
const line = { width: 3, height: 1, source: 0, tiles: [2, 10, 8] };
const square = { width: 2, height: 2, source: 0, tiles: [6, 8, 3, 8] };
const split = { width: 2, height: 2, source: 0, tiles: [2, 8, 2, 8] };

export default [
    { puzzle: line, state: { cells: [0, 0, 0] }, caption: '水源から全部のマスに水が届けば完成です。', verdict: 'ok', solved: true, rule: 0 },
    { puzzle: square, state: { cells: [0, 0, 0, 0] }, caption: '枝分かれした管もあります。', verdict: 'ok', solved: true, rule: 0 },
    { puzzle: split, state: { cells: [0, 0, 0, 0] }, caption: '漏れがなくても、水の届かない管があると完成しません。', verdict: 'ng', rule: 0 },
    { puzzle: line, state: { cells: [0, 1, 0] }, caption: '口が合わないと水が漏れます。', verdict: 'ng', rule: 1 }
];
