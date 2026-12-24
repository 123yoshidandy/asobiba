/** 遊び方の図（4×4。解は SOLUTION） */

const SIZE = [150, 150];
const SOLUTION = [1, 2, 3, 4, 2, 3, 4, 1, 3, 4, 1, 2, 4, 1, 2, 3];
const NONE = [0, 0, 0, 0];

function board(clues, put = {}, givens = {}) {
    const g = Array.from({ length: 16 }, (_, i) => givens[i] ?? 0);
    return {
        puzzle: { size: 4, clues: { top: NONE, bottom: NONE, left: NONE, right: NONE, ...clues }, givens: g },
        state: { values: g.map((v, i) => put[i] ?? v), notes: new Array(16).fill(0) }
    };
}

export default [
    { ...board({ left: [4, 0, 0, 0] }, { 0: 1, 1: 2, 2: 3, 3: 4 }), size: SIZE, rule: 0, verdict: 'ok', highlight: [0, 1, 2, 3], caption: '数字はビルの高さです。どの行にも列にも、1〜4 が1つずつ入ります。' },
    { ...board({ left: [2, 0, 0, 0] }, { 0: 2, 1: 1, 2: 4, 3: 3 }), size: SIZE, rule: 1, verdict: 'ok', caption: '左から見ると、2 と 4 の2棟だけが見えます。1 は 2 の後ろ、3 は 4 の後ろに隠れます。' },
    { ...board({ left: [3, 0, 0, 0] }, { 0: 4, 1: 1, 2: 2, 3: 3 }), size: SIZE, rule: 1, verdict: 'ng', caption: '手前に 4 があると1棟しか見えないので、外の数字 3 に合いません。' },
    { ...board({ left: [1, 0, 0, 0] }, { 0: 4 }), size: SIZE, rule: 1, verdict: 'ok', highlight: [0], caption: '決め手：外が 1 なら、手前はいちばん高いビルです。' },
    { ...board({ top: [4, 3, 2, 1], left: [4, 3, 2, 1] }, Object.fromEntries(SOLUTION.map((v, i) => [i, v]))), size: SIZE, rule: 2, verdict: 'ok', solved: true, caption: 'すべての行と列が、外の数字と合っていれば完成です。' }
];
