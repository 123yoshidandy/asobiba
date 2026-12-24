/** 遊び方の図：5×5 の小さな盤 */

import { endsOf } from './logic.js';

const SIZE = [150, 150];

function board(balls, fired, marks = balls, done = false) {
    const puzzle = { size: 5, balls: balls.length, ends: endsOf(5, balls) };
    return { puzzle, state: { marks: Array.from({ length: 25 }, (_, i) => (marks.includes(i) ? 1 : 0)), fired, wrong: [], done } };
}

export default [
    // 左の3番から入り、玉（3行目の右端の手前）に当たる
    { ...board([13], [17]), size: SIZE, rule: 1, caption: '進む先に玉があると「吸」（吸収）です。' },
    // 左の3番から入り、ななめ前の玉で上へ曲がる
    { ...board([17], [17]), size: SIZE, rule: 1, caption: '右ななめ前の玉を避けて左へ曲がります。入り口と出口に同じ番号が付きます。' },
    { ...board([5], [15]), size: SIZE, rule: 2, caption: '入り口のすぐ横に玉があると「返」（反射）です。' },
    { ...board([12, 3], [0], [12, 3], true), size: SIZE, rule: 3, verdict: 'ok', solved: true, caption: '玉の印が全部の結果に合えば当たりです。' },
    { ...board([12, 3], [0], [11, 3]), size: SIZE, rule: 3, verdict: 'ng', caption: '1つでも場所が違うと外れです。' }
];
