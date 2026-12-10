/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 4×4 で、同じ数字の重なり・黒の置き方・隣りあう黒・ひとりぼっちの白・完成・ヒントの考え方を見せる
 * 4×4 の盤は、どの行・列にも黒でない数字の重なりがないように作ってある（上から1行目の 2 と、3行目の 4 が、黒にする数字）
 */

const SIZE = [176, 176];
// 盤（解けた例の数字）。黒マスの数字は、同じ行・列の白と重なる数字にしてある
const GRID = [
    1, 2, 2, 4,
    3, 4, 1, 2,
    2, 1, 4, 4,
    4, 3, 2, 1
];

// 印・黒を cell → 値（1=黒・2=印）で書いて、問題と状態を作る
function board({ grid = GRID, marks = {} }) {
    return { puzzle: { size: 4, grid }, state: { marks: Array.from({ length: 16 }, (_, i) => marks[i] ?? 0) } };
}

export default [
    {
        ...board({}), size: SIZE, rule: 1, verdict: 'ng', highlight: [1, 2],
        caption: '1行目に 2 が2つあります。同じ行に同じ数字が残ってはいけないので、どちらかを黒く塗ります。'
    },
    {
        ...board({ marks: { 2: 1 } }), size: SIZE, rule: 1, verdict: 'ok',
        caption: '右の 2 を黒にしました。もう1行目に重なる数字はありません。黒いマスは、数字の重なりを数えません。'
    },
    {
        ...board({ marks: { 1: 1, 2: 1 } }), size: SIZE, rule: 2, verdict: 'ng',
        caption: '黒を縦か横にくっつけてはいけません。となりあった黒には「！」が付きます（斜めなら大丈夫です）。'
    },
    {
        ...board({ grid: [1, 2, 3, 4, 2, 4, 1, 3, 3, 1, 4, 2, 4, 3, 2, 1], marks: { 1: 1, 4: 1 } }), size: SIZE, rule: 3, verdict: 'ng', highlight: [0],
        caption: '左上の白は、黒に囲まれてほかの白とつながっていません。白は全部つながっていなければいけません。'
    },
    {
        ...board({ marks: { 2: 1, 3: 2, 6: 2 } }), size: SIZE, rule: 4, verdict: 'ok', highlight: [3],
        caption: '黒のとなりは、かならず白です。そこで、白と決まったマスに「印」（円）を付けておくと、考えやすくなります。'
    },
    {
        ...board({ marks: { 2: 1, 11: 1 } }), size: SIZE, rule: 4, verdict: 'ok', solved: true,
        caption: '数字の重なりがなく、黒が隣りあわず、白が全部つながれば完成です。'
    }
];
