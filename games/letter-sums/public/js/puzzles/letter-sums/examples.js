/** 遊び方の図：あ＋あ＝いう（あ＝5、い＝1、う＝0） */

const SIZE = [150, 100];

function board(values, givens = [-1, -1, -1]) {
    return { puzzle: { words: ['あ', 'あ', 'いう'], glyphs: ['あ', 'い', 'う'], givens }, state: { values: givens.map((g, i) => (g >= 0 ? g : values[i])), elim: [0, 0, 0] } };
}

export default [
    { ...board([5, 1, 0]), size: SIZE, rule: 0, verdict: 'ok', solved: true, caption: 'あ＝5、い＝1、う＝0 なら、5＋5＝10 で正しい筆算になります。小さい数字が、決めた数字です。' },
    { ...board([1, 1, -1]), size: SIZE, rule: 1, verdict: 'ng', caption: '違う文字に同じ数字（ここでは 1）は使えません。' },
    { ...board([0, 0, 0]), size: SIZE, rule: 1, verdict: 'ng', caption: '「いう」は2けたなので、先頭の「い」は 0 にできません。' },
    { ...board([-1, -1, -1], [-1, 1, -1]), size: SIZE, rule: 2, verdict: 'ok', caption: '手がかりの例：2つの1けたの和が2けたなら、十の位の「い」は繰り上がりの 1 です。' },
    { ...board([4, 1, 0]), size: SIZE, rule: 2, verdict: 'ng', caption: '4＋4 は 10 にならないので、位が合いません。' }
];
