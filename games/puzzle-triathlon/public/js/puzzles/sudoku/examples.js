// games/sudoku からコピーしたファイル。ここでは直さず、games/sudoku で直してから同期する
/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 6×6（ブロックは横3×たて2）で、行にない数字・行・列・ブロックの重なり・完成を見せる
 */

// 6×6 の答え（1行ずつ）
const ANSWER = ['123456', '456123', '231564', '564231', '312645', '645312'].join('').split('').map(Number);
const SIZE = [150, 150];

// 最初からある数字（. は空き）と、書いた数字（. は書いていない）から、問題と状態を作る
function board(givenRows, valueRows) {
    const givens = givenRows.join('').split('').map(ch => (ch === '.' ? 0 : Number(ch)));
    const values = valueRows.join('').split('').map(ch => (ch === '.' ? 0 : Number(ch)));
    return { puzzle: { size: 6, boxWidth: 3, boxHeight: 2, givens }, state: { values, notes: new Array(36).fill(0) } };
}
const EMPTY_ROWS = ['......', '......', '......', '......', '......', '......'];
const withRow = (rows, r, text) => rows.map((row, i) => (i === r ? text : row));

// 答えから、空きのマス（holes）を除いた最初の数字と、空きに書いた答え
const holes = new Set([1, 3, 8, 10, 13, 16, 20, 23, 25, 27, 30, 34]);
const toRows = (list) => Array.from({ length: 6 }, (_, r) => list.slice(r * 6, r * 6 + 6).join(''));
const solvedGivens = toRows(ANSWER.map((d, i) => (holes.has(i) ? '.' : d)));
const solvedValues = toRows(ANSWER.map((d, i) => (holes.has(i) ? d : '.')));

export default [
    {
        ...board(withRow(EMPTY_ROWS, 0, '123.56'), withRow(EMPTY_ROWS, 0, '...4..')), size: SIZE, rule: 0, verdict: 'ok', highlight: [3],
        caption: '6×6 は 1〜6 を使います。上の行にない数字は 4 だけです。'
    },
    {
        ...board(withRow(EMPTY_ROWS, 0, '123.56'), withRow(EMPTY_ROWS, 0, '...2..')), size: SIZE, rule: 1, verdict: 'ng', highlight: [1],
        caption: '同じ行（よこ）に 2 が2つあるので、だめです（数字が赤くなります）。'
    },
    {
        ...board(['1.....', '4.....', '2.....', '5.....', '3.....', '......'], withRow(EMPTY_ROWS, 5, '1.....')), size: SIZE, rule: 1, verdict: 'ng', highlight: [0],
        caption: '同じ列（たて）に 1 が2つあるので、だめです。'
    },
    {
        ...board(['123...', '45....', ...EMPTY_ROWS.slice(2)], withRow(EMPTY_ROWS, 1, '..1...')), size: SIZE, rule: 1, verdict: 'ng', highlight: [0],
        caption: '太線のブロックの中にも、同じ数字は入れられません。'
    },
    {
        ...board(solvedGivens, solvedValues), size: SIZE, rule: 1, verdict: 'ok', solved: true,
        caption: 'どの行・列・ブロックにも 1〜6 が1つずつ入ると完成です。'
    }
];
