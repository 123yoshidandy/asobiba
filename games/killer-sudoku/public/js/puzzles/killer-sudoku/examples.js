/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 6×6 の盤で、ケージの合計・合計をこえるまちがい・数字の組み合わせ・残りの1マス・完成を見せる
 * 6×6 の答え（1行ずつ）：123456 / 456123 / 231564 / 564231 / 312645 / 645312（枠は 3×2）
 */

const SIZE = [176, 176];
const ANSWER = [
    1, 2, 3, 4, 5, 6,
    4, 5, 6, 1, 2, 3,
    2, 3, 1, 5, 6, 4,
    5, 6, 4, 2, 3, 1,
    3, 1, 2, 6, 4, 5,
    6, 4, 5, 3, 1, 2
];
// ケージ（どれも2マス）。同じ文字が同じケージ
const LAYOUT = [
    'AABBCC',
    'DDEFFG',
    'HIEJKG',
    'HILJKM',
    'NNLOOM',
    'PPQQRR'
].join('');
const GROUPS = {};
[...LAYOUT].forEach((ch, cell) => { (GROUPS[ch] ??= []).push(cell); });
const CAGES = Object.values(GROUPS).map(cells => ({ cells, sum: cells.reduce((s, c) => s + ANSWER[c], 0) }));

// 数字（cell: 数字）を、最初からある数字と書いた数字に分けて、問題と状態を作る
function board({ givens = {}, values = {} }) {
    const fill = (map) => Array.from({ length: 36 }, (_, i) => map[i] ?? 0);
    return {
        puzzle: { size: 6, boxWidth: 3, boxHeight: 2, givens: fill(givens), cages: CAGES.map(c => ({ cells: c.cells.slice(), sum: c.sum })) },
        state: { values: fill(values), notes: new Array(36).fill(0) }
    };
}

// 計算まぜの例：左上の2つを差、右上を積にする
function opBoard(values) {
    const made = board({ values });
    made.puzzle.cages[0] = { ...made.puzzle.cages[0], sum: 1, op: '-' };
    made.puzzle.cages[2] = { ...made.puzzle.cages[2], sum: 30, op: '*' };
    return made;
}

// 完成の例：答えのうち、いくつかを最初からある数字にして、残りを書いた数字にする
const solvedGivens = Object.fromEntries([0, 9, 14, 21, 28, 35].map(i => [i, ANSWER[i]]));
const solvedValues = Object.fromEntries(ANSWER.map((d, i) => [i, d]).filter(([i]) => !(i in solvedGivens)));

export default [
    {
        ...board({ values: { 0: 1, 2: 1 } }), size: SIZE, rule: 0, verdict: 'ng', highlight: [],
        caption: 'ふつうのナンプレと同じで、同じ行・列・枠に同じ数字は入りません。同じ行に 1 が2つあるので、だめです（赤くなります）。'
    },
    {
        ...board({ givens: { 5: 6 }, values: { 0: 1, 1: 2 } }), size: SIZE, rule: 1, verdict: 'ok', highlight: [0, 1],
        caption: '点線で囲んだ範囲がケージで、角の小さな数字が合計です。左上は「3」なので、1 と 2 を入れると合計が 3 になり、合っています。'
    },
    {
        ...board({ values: { 0: 2, 1: 3 } }), size: SIZE, rule: 1, verdict: 'ng', highlight: [],
        caption: '合計をこえると、だめです。「3」のケージに 2 と 3 を入れると、合計が 5 になってしまいます（赤くなります）。'
    },
    {
        ...board({}), size: SIZE, rule: 1, highlight: [4, 5],
        caption: '2マスで合計が 11 になる組み合わせは、5 と 6 だけです（6×6 の場合）。合計から、入る数字がしぼれます。'
    },
    {
        ...board({ values: { 6: 4 } }), size: SIZE, rule: 1, highlight: [7],
        caption: '「9」のケージの片方が 4 なら、もう片方は 9 − 4 ＝ 5 です。ケージは、のこりが1マスになると、足し算で決まります。'
    },
    {
        ...opBoard({ 0: 1, 1: 2 }), size: SIZE, rule: 4, highlight: [0, 1],
        caption: '「計算まぜ」の記号。「−1」は2マスの差が 1、「×30」はかけて 30 になる組み合わせです。'
    },
    {
        ...board({ givens: solvedGivens, values: solvedValues }), size: SIZE, rule: 2, verdict: 'ok', solved: true,
        caption: 'すべてのマスが埋まり、行・列・枠の重なりも、ケージの合計のまちがいもなければ完成です。'
    }
];
