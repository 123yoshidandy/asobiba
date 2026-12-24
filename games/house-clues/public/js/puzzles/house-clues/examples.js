/** 遊び方の図：3軒の小さな例 */

const SIZE = [180, 110];

// houses：項目ごとの、左から並んだ値の番号（-1 は決めていない）
function board(rows, clues) {
    const marks = Array(rows.length * 9).fill(0);
    rows.forEach((row, cat) => row.forEach((v, h) => { if (v >= 0) marks[(cat * 3 + v) * 3 + h] = 2; }));
    return { puzzle: { houses: 3, cats: rows.length, clues }, state: { marks } };
}

const LEFT = { t: 'left', a: [0, 0], b: [0, 1] };
const SAME = { t: 'same', a: [0, 0], b: [1, 0] };

export default [
    { ...board([[0, 1, 2], [0, 1, 2]], [SAME]), size: SIZE, rule: 0, verdict: 'ok', solved: true, caption: '上の段が人、下の段が屋根です。手がかりが成り立っています。' },
    { ...board([[0, 0, -1], [-1, -1, -1]], []), size: SIZE, rule: 1, verdict: 'ng', caption: '同じものは2軒にありません。' },
    { ...board([[0, 2, 1], [-1, -1, -1]], [LEFT]), size: SIZE, rule: 2, verdict: 'ng', caption: 'ハルとナツの間に家があると「すぐ左」ではありません。' },
    { ...board([[0, 1, -1], [0, 1, -1]], [SAME]), size: SIZE, rule: 3, verdict: 'ok', solved: true, caption: '最後の1つは、書かなくても決まります。' }
];
