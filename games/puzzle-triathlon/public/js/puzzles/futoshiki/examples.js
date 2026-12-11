// games/futoshiki からコピーしたファイル。ここでは直さず、games/futoshiki で直してから同期する
/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 4×4 で、行にない数字・同じ数字の重なり・不等号の向き・不等号からわかること・完成を見せる
 * 4×4 の答え（1行ずつ）：1234 / 3412 / 2143 / 4321
 */

const SIZE = [176, 176];
const ANSWER = [1, 2, 3, 4, 3, 4, 1, 2, 2, 1, 4, 3, 4, 3, 2, 1];

// 最初からある数字（cell: 数字）と、書いた数字（cell: 数字）、不等号（[小さいマス, 大きいマス]）から、問題と状態を作る
function board({ givens = {}, values = {}, lt = [] }) {
    const fill = (map) => Array.from({ length: 16 }, (_, i) => map[i] ?? 0);
    return { puzzle: { size: 4, givens: fill(givens), lt }, state: { values: fill(values), notes: new Array(16).fill(0) } };
}

// 完成の例：答えのうち、cells だけを最初からある数字にして、残りを書いた数字にする
const solvedGivens = Object.fromEntries([4, 7, 9, 14].map(i => [i, ANSWER[i]]));
const solvedValues = Object.fromEntries(ANSWER.map((d, i) => [i, d]).filter(([i]) => !(i in solvedGivens)));

export default [
    {
        ...board({ givens: { 0: 1, 1: 2, 2: 3 }, values: { 3: 4 } }), size: SIZE, rule: 0, verdict: 'ok', highlight: [3],
        caption: '4×4 なら 1〜4 を使います。どの行・列にも1つずつ入るので、上の行にない数字は 4 だけです。'
    },
    {
        ...board({ givens: { 0: 1, 2: 3 }, values: { 1: 2, 3: 2 } }), size: SIZE, rule: 0, verdict: 'ng', highlight: [1, 3],
        caption: '同じ行に 2 が2つあるので、だめです（数字が赤くなります）。列でも同じです。'
    },
    {
        ...board({ values: { 0: 3, 1: 2 }, lt: [[0, 1]] }), size: SIZE, rule: 1, verdict: 'ng',
        caption: '記号は、とがったほうが小さい数字です。左が 3、右が 2 では「左 ＜ 右」にならず、だめです。'
    },
    {
        ...board({ values: { 0: 1, 4: 3 }, lt: [[0, 4]] }), size: SIZE, rule: 1, verdict: 'ok',
        caption: 'たての記号も同じで、とがった上のほうが小さい数字です。上が 1、下が 3 なら合っています。'
    },
    {
        ...board({ givens: { 2: 3 }, values: { 0: 1 }, lt: [[0, 1], [1, 2]] }), size: SIZE, rule: 1, highlight: [0],
        caption: '右はしが 3 で、「＜」が2つ続いています。まん中は 2 以下、いちばん左は 1 しか入りません。'
    },
    {
        ...board({ givens: solvedGivens, values: solvedValues, lt: [[0, 1], [1, 2], [2, 3], [1, 5], [9, 8], [15, 14]] }), size: SIZE, rule: 2, verdict: 'ok', solved: true,
        caption: 'すべてのマスが埋まり、行・列の重なりも、不等号のまちがいもなければ完成です。'
    }
];
