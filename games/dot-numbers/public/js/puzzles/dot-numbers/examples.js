// 遊び方の図（4×4 の上の2行だけを書き込んだ例。丸は [左のマス, 1 白丸・2 黒丸] で横に並ぶ）
const board = (right = []) => {
    const list = new Array(16).fill(0);
    for (const [cell, dot] of right) list[cell] = dot;
    return { size: 4, right: list, down: new Array(16).fill(0), givens: new Array(16).fill(0) };
};
const state = (...rows) => {
    const values = [...rows.flat(), ...new Array(16)].slice(0, 16).map(v => v ?? 0);
    return { values, notes: values.map(() => []) };
};
const size = [132, 132];

export const examples = [
    { puzzle: board(), state: state([1, 3, 1]), rule: 0, verdict: 'ng', size, caption: '同じ行に 1 が2つあります。' },
    { puzzle: board([[0, 1]]), state: state([3, 4]), rule: 1, verdict: 'ok', size, caption: '白丸の両側は 3 と 4。差が1です。' },
    { puzzle: board([[0, 2]]), state: state([2, 4]), rule: 2, verdict: 'ok', size, caption: '黒丸の両側は 2 と 4。4 は 2 の2倍です。' },
    { puzzle: board(), state: state([2, 3]), rule: 3, verdict: 'ng', size, caption: '丸がないのに、2 と 3 は差が1です。' }
];
