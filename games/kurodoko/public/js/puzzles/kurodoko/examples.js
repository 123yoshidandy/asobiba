/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 5×5 で、数字の見え方・黒で見えなくなること・隣りあう黒・ひとりぼっちの白・完成を見せる
 * 黒の置き方は、解の黒マス（2・5・11・13・22）から選んである
 */

const SIZE = [176, 176];
// 数字が入った盤（解けた例）。上から1行目の 2、3行目の 3、右から2列目の 9 など
const GRID = [
    2, 0, 0, 0, 0,
    0, 0, 6, 5, 0,
    3, 0, 0, 0, 0,
    0, 6, 7, 0, 9,
    4, 3, 0, 3, 0
];

// 黒（1）・印（2）を cell → 値で書いて、問題と状態を作る
function board({ grid = GRID, marks = {} }) {
    return { puzzle: { size: 5, grid }, state: { marks: Array.from({ length: 25 }, (_, i) => marks[i] ?? 0) } };
}

// 左上と右下に数字だけがある盤
const CORNERS = new Array(25).fill(0);
CORNERS[0] = 1;
CORNERS[24] = 9;

export default [
    {
        ...board({}), size: SIZE, rule: 1, verdict: 'ok', highlight: [19],
        caption: '右の列の 9 は、自分から上下左右にまっすぐ見える白の数です。上に3マス・下に1マス・左に4マス、自分を入れて 9 マス見えます（黒がなければ、盤のはしまで見えます）。'
    },
    {
        ...board({ marks: { 5: 1, 11: 1 } }), size: SIZE, rule: 1, verdict: 'ok', highlight: [10],
        caption: '左の 3 の上と右を黒にすると、見えるのは自分と下の2マスで、ちょうど 3 です。見える数が合うと、数字の下に線が出ます。'
    },
    {
        ...board({ marks: { 2: 1, 5: 1 } }), size: SIZE, rule: 1, verdict: 'ok', highlight: [0],
        caption: '左上の 2 は、下がすぐ黒で見えず、右も2マス先が黒です。見えるのは自分と右の1マスで、ちょうど 2 です。'
    },
    {
        ...board({ marks: { 11: 1, 12: 1 } }), size: SIZE, rule: 2, verdict: 'ng',
        caption: '黒を縦か横にくっつけてはいけません。となりあった黒には「！」が付きます（斜めなら大丈夫です）。'
    },
    {
        ...board({ grid: CORNERS, marks: { 1: 1, 5: 1 } }), size: SIZE, rule: 3, verdict: 'ng', highlight: [0],
        caption: '左上の 1 は、見える数は合っています。でも、黒に囲まれて、ほかの白とつながっていません。白は全部つながっていなければいけません。'
    },
    {
        ...board({ marks: { 2: 1, 5: 1, 11: 1, 13: 1, 22: 1 } }), size: SIZE, rule: 4, verdict: 'ok', solved: true,
        caption: 'どの数字も見える数が合い、黒が隣りあわず、白が全部つながれば完成です。'
    }
];
