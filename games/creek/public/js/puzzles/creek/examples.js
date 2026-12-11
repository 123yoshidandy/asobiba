/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 5×5 で、数字が合う（3・0・4）・数字より黒が多い・白が分かれる・完成を見せる
 * 黒の置き方は、解の黒マス（1・2・7・8・11・12・13・22・23）から選んである
 * 光らせる番号：0〜24 がマス、25 + 頂点の番号 が角の数字（logic.js の先頭）
 */

const SIZE = [176, 176];
// 数字が入った盤（解けた例）。頂点は 4×4 で、左上から右へ・下へ
const CLUES = [
    1, 3, -1, 1,
    -1, 3, 4, -1,
    -1, 2, 2, -1,
    0, -1, 2, 1
];
// 白がまん中の列で左右に分かれる例（どの数字も合っている）
const WALL = [
    0, 2, 2, 0,
    0, 2, 2, 0,
    0, 2, 2, 0,
    0, 2, 2, 0
];

// 黒（1）・印（2）を cell → 値で書いて、問題と状態を作る
function board({ clues = CLUES, black = [], white = [] }) {
    const marks = new Array(25).fill(0);
    black.forEach(i => { marks[i] = 1; });
    white.forEach(i => { marks[i] = 2; });
    return { puzzle: { size: 5, clues }, state: { marks } };
}

export default [
    {
        ...board({ black: [1, 2, 7] }), size: SIZE, rule: 1, verdict: 'ok', highlight: [26],
        caption: '上の段の 3 は、まわりの4マスのうち3マスを黒にする、という数字です。ここは、3マスが黒で、ちょうど合っています。数字が合うと、丸が太く色づきます。'
    },
    {
        ...board({ white: [15, 16, 20, 21] }), size: SIZE, rule: 1, verdict: 'ok', highlight: [37],
        caption: '左下の 0 は、まわりの4マスに、黒が1つもないという数字です。4マスとも白です（印を付けておくと、あとで見分けやすくなります）。'
    },
    {
        ...board({ black: [7, 8, 12, 13] }), size: SIZE, rule: 1, verdict: 'ok', highlight: [31],
        caption: '真ん中の 4 は、まわりの4マスが全部黒です。ほかの数字は、まだ足りないだけなので、まちがいではありません。'
    },
    {
        ...board({ black: [16] }), size: SIZE, rule: 1, verdict: 'ng',
        caption: '0 のまわりに黒を塗ってしまいました。黒が数字より多いと、その角に赤い破線が付きます。'
    },
    {
        ...board({ clues: WALL, black: [2, 7, 12, 17, 22] }), size: SIZE, rule: 2, verdict: 'ng',
        caption: 'どの数字も合っていますが、白が左と右に分かれています。白は、全部が縦横につながっていなければいけません。'
    },
    {
        ...board({ black: [1, 2, 7, 8, 11, 12, 13, 22, 23] }), size: SIZE, rule: 3, verdict: 'ok', solved: true,
        caption: 'どの数字も黒の数が合い、白が全部つながれば完成です。黒がつながっていなくても、かまいません。'
    }
];
