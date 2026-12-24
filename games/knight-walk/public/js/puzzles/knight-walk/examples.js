// 遊び方の図（3×3 のまん中がない盤は、8マスを騎士の動きで一周できる）
const puzzle = { width: 3, height: 3, holes: [4], givens: [1, 0, 0, 0, 0, 0, 0, 0, 0] };
const state = (values) => ({ values, notes: values.map(() => []) });
const size = [130, 130];
const full = [1, 4, 7, 6, 0, 2, 3, 8, 5];

export const examples = [
    { puzzle, state: state(full), solved: true, rule: 0, verdict: 'ok', size, caption: '1 から 8 まで、騎士の動きで全部のマスを回りました。' },
    { puzzle, state: state([1, 0, 0, 0, 0, 2, 0, 0, 0]), rule: 1, verdict: 'ok', size, caption: '2 は 1 から横に2・縦に1。あいだは飛びこえます。' },
    { puzzle, state: state([1, 2, 0, 0, 0, 0, 0, 0, 0]), rule: 1, verdict: 'ng', size, caption: 'すぐ隣は、騎士の動きではありません。' },
    { puzzle: { ...puzzle, givens: [1, 0, 0, 0, 0, 0, 0, 8, 0] }, state: state([1, 0, 0, 0, 0, 0, 0, 8, 0]), rule: 2, size, caption: '1 と最後の数は、はじめから見えています。' }
];
