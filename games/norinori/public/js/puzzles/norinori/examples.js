/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 4×4 の盤（領域3つ）で、領域の黒の数・黒が3つつながる誤り・ドミノが領域をまたぐこと・白の印・完成を見せる
 * 盤は、左上の領域（A）に黒が 0・1、右の領域（B）に黒が 7・11、下の領域（C）に黒が 12・13 の入る形
 */

const SIZE = [176, 176];
// 領域の番号（0＝A・1＝B・2＝C）
const REGIONS = [
    0, 0, 0, 0,
    0, 0, 0, 1,
    2, 2, 1, 1,
    2, 2, 2, 2
];

// 黒・印を cell → 値（1=黒・2=印）で書いて、問題と状態を作る
function board({ regions = REGIONS, marks = {} }) {
    return { puzzle: { size: 4, regions }, state: { marks: Array.from({ length: 16 }, (_, i) => marks[i] ?? 0) } };
}

export default [
    {
        ...board({}), size: SIZE, rule: 0, verdict: 'ng', highlight: [0, 1, 2, 3, 4, 5, 6],
        caption: '太い線で囲まれた、左上の領域（光っているマス）です。この領域に、黒を2つ塗ります。'
    },
    {
        ...board({ marks: { 0: 1, 1: 1, 2: 1 } }), size: SIZE, rule: 0, verdict: 'ng',
        caption: '1つの領域に黒が3つ入ってしまいました。黒は、領域ごとにちょうど2つです。'
    },
    {
        ...board({ marks: { 5: 1, 6: 1, 10: 1 } }), size: SIZE, rule: 1, verdict: 'ng',
        caption: '黒が3つ、L字につながりました。まん中の黒に、となりの黒が2つあるので「！」が付きます。黒のとなりの黒は、ちょうど1つです。'
    },
    {
        ...board({ marks: { 7: 1, 11: 1 } }), size: SIZE, rule: 2, verdict: 'ok',
        caption: '黒が縦に2つ、ちょうど組になっています。となりに黒が1つずつなので、これでよいです（領域Bの黒も2つ）。'
    },
    {
        ...board({ marks: { 0: 1, 1: 1, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2 } }), size: SIZE, rule: 3, verdict: 'ok', highlight: [2],
        caption: '領域に黒が2つそろったら、残りは白です。白と決めたマスに「印」（円）を付けておくと、考えやすくなります。'
    },
    {
        ...board({ marks: { 0: 1, 1: 1, 7: 1, 11: 1, 12: 1, 13: 1 } }), size: SIZE, rule: 3, verdict: 'ok', solved: true,
        caption: 'どの領域も黒が2つで、どの黒もとなりに黒が1つだけ。これで完成です。'
    }
];
