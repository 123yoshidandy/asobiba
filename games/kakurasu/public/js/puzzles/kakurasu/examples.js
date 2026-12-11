/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 4×4 で、行の合計・列の合計・超えたまちがい・印・塗れなくなったまちがい・完成を見せる
 * 答えは、1行目 1・3列目／2行目 2列目／3行目 1・4列目／4行目 2・3列目
 */

const SIZE = [176, 176];
const PUZZLE = { size: 4, rows: [4, 2, 5, 5], cols: [4, 6, 5, 3] };

// 塗る（1）・印（2）を cell → 値で書いて、状態を作る
const board = (marks = {}) => ({ puzzle: PUZZLE, state: { marks: Array.from({ length: 16 }, (_, i) => marks[i] ?? 0) } });

export default [
    {
        ...board({ 0: 1, 2: 1 }), size: SIZE, rule: 1, verdict: 'ok', highlight: [0, 2],
        caption: '1行目は、1列目と3列目を塗って 1+3 で 4。右の 4 と合ったので、数字の下に線が出ます。'
    },
    {
        ...board({ 5: 1, 13: 1 }), size: SIZE, rule: 2, verdict: 'ok', highlight: [5, 13],
        caption: '2列目は、2行目と4行目を塗って 2+4 で 6。下の 6 と合っています。'
    },
    {
        ...board({ 6: 1, 7: 1 }), size: SIZE, rule: 2, verdict: 'ng',
        caption: '2行目の数字は 2 なのに、3列目と4列目を塗ると 3+4 で 7 になり、超えてしまいます。超えた行や列の塗ったマスには「！」が付きます。'
    },
    {
        ...board({ 4: 2, 6: 2, 7: 2, 5: 1 }), size: SIZE, rule: 3, verdict: 'ok', highlight: [5],
        caption: '2行目の 2 は、2列目だけを塗るとちょうどです。ほかのマスには「塗らない」の印（×）を付けておくと、考えやすくなります。'
    },
    {
        ...board({ 0: 2, 2: 2, 3: 2 }), size: SIZE, rule: 3, verdict: 'ng',
        caption: '1行目の 4 に届くには、塗れるマスが足りません（残りの 2列目だけでは 2 にしかなりません）。印を付けすぎたところには「！」が付きます。'
    },
    {
        ...board({ 0: 1, 2: 1, 5: 1, 8: 1, 11: 1, 13: 1, 14: 1 }), size: SIZE, rule: 3, verdict: 'ok', solved: true,
        caption: 'どの行も、どの列も、数字に合えば完成です。'
    }
];
