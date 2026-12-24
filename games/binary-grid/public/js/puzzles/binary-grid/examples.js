/** 遊び方の図（4×4。解は SOLUTION） */

const SIZE = [132, 132];
const SOLUTION = [1, 2, 1, 2, 1, 2, 2, 1, 2, 1, 1, 2, 2, 1, 2, 1];

// 印は 0 空き・1 は「0」・2 は「1」
function board(givens, put = {}) {
    const g = Array.from({ length: 16 }, (_, i) => givens[i] ?? 0);
    return { puzzle: { size: 4, givens: g }, state: { values: g.map((v, i) => put[i] ?? v), notes: new Array(16).fill(0) } };
}

export default [
    { ...board({}, { 0: 1, 1: 2, 2: 1, 3: 2 }), size: SIZE, rule: 0, verdict: 'ok', highlight: [0, 1, 2, 3], caption: '4×4 なら、どの行にも列にも 0 が2個、1 が2個ずつ入ります。0 は丸、1 は四角で見分けます。' },
    { ...board({}, { 4: 1, 5: 1, 6: 1 }), size: SIZE, rule: 1, verdict: 'ng', caption: '同じ数字を3つ続けてはいけません。たてでも同じです。' },
    { ...board({ 0: 2, 1: 2 }, { 2: 1 }), size: SIZE, rule: 1, verdict: 'ok', highlight: [2], caption: '1 が2つ並んだら、そのとなりは必ず 0 です。これがいちばんの手がかりです。' },
    { ...board({}, { 0: 1, 1: 2, 2: 1, 3: 2, 8: 1, 9: 2, 10: 1, 11: 2 }), size: SIZE, rule: 2, verdict: 'ng', caption: '1行目と3行目が同じ並びなので、だめです。' },
    { ...board({ 0: 1, 3: 2, 5: 2, 10: 1, 13: 1 }, Object.fromEntries(SOLUTION.map((v, i) => [i, v]))), size: SIZE, rule: 2, verdict: 'ok', solved: true, caption: '全部のマスが決まりに合っていれば完成です。' }
];
