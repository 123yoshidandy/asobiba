/** 遊び方の図（3×3。解は 1 2 3 / 8 9 4 / 7 6 5） */

const SIZE = [120, 120];

function board(givens, put = {}) {
    const g = Array.from({ length: 9 }, (_, i) => givens[i] ?? 0);
    return { puzzle: { size: 3, givens: g }, state: { values: g.map((v, i) => put[i] ?? v), notes: g.map(() => []) } };
}

export default [
    { ...board({ 0: 1, 4: 9 }, { 1: 2, 2: 3, 3: 8, 5: 4, 6: 7, 7: 6, 8: 5 }), size: SIZE, rule: 0, verdict: 'ok', solved: true, caption: '1 から 9 まで、順にとなりへ進んで、全部のマスを1回ずつ通ります。' },
    { ...board({ 0: 1 }, { 4: 2 }), size: SIZE, rule: 1, verdict: 'ok', highlight: [0, 4], caption: '斜めのマスも「となり」です。1 の斜め下に 2 を置けます。' },
    { ...board({ 0: 1 }, { 2: 2 }), size: SIZE, rule: 1, verdict: 'ng', caption: '1マス飛びこえた場所には置けません。' },
    { ...board({ 0: 1, 2: 3 }), size: SIZE, rule: 2, verdict: undefined, highlight: [1], caption: '決め手：1 と 3 の両方のとなりを探します。2 が入るのは、光っているマスか中央です。' },
    { ...board({ 0: 1, 8: 5 }, { 4: 1 }), size: SIZE, rule: 0, verdict: 'ng', caption: '同じ数は、2回使えません。' }
];
