/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 6×6 の盤を、4つの領域に分けた手書きの例（解が1つとは限らない）。
 *   領域 0：いちばん上の1行　領域 1：左上の 3×2　領域 2：右上の 3×2　領域 3：下の 6×3
 * 完成の形は、I（上の行）・L（左）・T（右）・S（下）。マスの番号は、上から行ごとに 0〜35
 */

const SIZE = [180, 180];
const REGIONS = [
    0, 0, 0, 0, 0, 0,
    1, 1, 1, 2, 2, 2,
    1, 1, 1, 2, 2, 2,
    3, 3, 3, 3, 3, 3,
    3, 3, 3, 3, 3, 3,
    3, 3, 3, 3, 3, 3
];

// 塗るマスの番号の配列から、問題と状態を作る
function board(shaded = [], marks = {}) {
    const state = new Array(36).fill(0);
    shaded.forEach(c => { state[c] = 1; });
    Object.entries(marks).forEach(([c, v]) => { state[c] = v; });
    return { puzzle: { size: 6, regions: REGIONS }, state: { marks: state } };
}

const I_TOP = [0, 1, 2, 3];
const L_LEFT = [6, 12, 13, 14];
const T_RIGHT = [9, 10, 11, 16];
const S_BOTTOM = [20, 21, 27, 28];

export default [
    {
        ...board(), size: SIZE, rule: 0,
        caption: '盤は、色と太い線で、4つの領域に分かれています。領域ごとに、ちょうど4マスつながった形を1つ塗ります。'
    },
    {
        ...board([...I_TOP, ...L_LEFT, ...T_RIGHT, ...S_BOTTOM]), size: SIZE, rule: 0, verdict: 'ok', solved: true,
        caption: '上から I・L・T・S の4つの形が、1つずつそろいました（回転・裏返しは同じ形です）。4マスの形がそろった領域には、形の文字が出ます。'
    },
    {
        ...board([...L_LEFT, 7]), size: SIZE, rule: 0, verdict: 'ng', highlight: [7],
        caption: '1つの領域に塗れるのは、ちょうど4マスです。5マス塗ったり、4マスがテトロミノ（つながった4マス）にならなかったりすると「！」が付きます。'
    },
    {
        ...board([...I_TOP, ...L_LEFT, ...T_RIGHT, 30, 31, 32, 33]), size: SIZE, rule: 1, verdict: 'ng',
        caption: '塗ったマスは全部つながっていなければいけません。下の I だけが離れています。'
    },
    {
        ...board([...I_TOP, ...L_LEFT, ...T_RIGHT, 21, 22, 23, 28]), size: SIZE, rule: 2, verdict: 'ng', highlight: [16, 22],
        caption: '同じ形は、辺で隣りあってはいけません。右の T と下の T が、縦に接しています（斜めなら大丈夫です）。'
    },
    {
        ...board([...I_TOP, 6, 7, 12, 13]), size: SIZE, rule: 3, verdict: 'ng',
        caption: '2×2 の4マスを全部塗ってはいけません。左の領域の四角（O の形）は、2×2 になるうえ、4マスの形にもなりません。'
    },
    {
        ...board([...I_TOP, ...L_LEFT], { 15: 2, 8: 2 }), size: SIZE, rule: 4, verdict: 'ok', highlight: [15],
        caption: '塗らないと決めたマスには、印（円）を付けておけます。印は、判定には使いません。'
    }
];
