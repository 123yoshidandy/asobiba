/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 3×3 で、斜線の引き方・数字 4・数字 0・数字を破る斜線・輪・完成を見せる
 * 問題の数字は、点ごとの文字列（左上から行ごと。数字のない点は '.'）
 */

const SIZE = [176, 176];
// 数字つきの問題（解は ＼／／・／＼＼・／／／。数字は 4・0・1・0）
const CLUES = '.....4.0......10';

// マスごとの斜線（1=／・2=＼）を cell → 値で書いて、問題と状態を作る
function board({ clues = CLUES, put = {} }) {
    return { puzzle: { size: 3, clues }, state: { cells: Array.from({ length: 9 }, (_, i) => put[i] ?? 0) } };
}

export default [
    {
        ...board({ put: { 0: 2, 1: 1 } }), size: SIZE, rule: 0,
        caption: 'マスには、右上と左下を結ぶ「／」か、左上と右下を結ぶ「＼」を、1本ずつ引きます。'
    },
    {
        ...board({ put: { 0: 2, 1: 1, 3: 1, 4: 2 } }), size: SIZE, rule: 1, verdict: 'ok', highlight: [0, 1, 3, 4],
        caption: '真ん中の点の数字は 4。この点のまわりの4つのマスの斜線が、全部この点に触れます。'
    },
    {
        ...board({ put: { 2: 1, 5: 2 } }), size: SIZE, rule: 1, verdict: 'ok', highlight: [2, 5],
        caption: '右の辺の点の数字は 0。この点には、斜線が1本も触れません。まわりのマスは、この点を避ける向きになります。'
    },
    {
        ...board({ put: { 2: 2 } }), size: SIZE, rule: 1, verdict: 'ng',
        caption: 'この「＼」は、数字 0 の点に触れています。0 の点に斜線が触れてはいけません。'
    },
    {
        puzzle: { size: 3, clues: '.2....2.........' },
        state: { cells: [1, 2, 0, 2, 1, 0, 0, 0, 0] },
        size: SIZE, rule: 2, verdict: 'ng',
        caption: '斜線がつながってひし形の輪ができています。輪を作ってはいけません。'
    },
    {
        ...board({ put: { 0: 2, 1: 1, 2: 1, 3: 1, 4: 2, 5: 2, 6: 1, 7: 1, 8: 1 } }), size: SIZE, rule: 3, verdict: 'ok', solved: true,
        caption: 'すべてのマスに斜線を引き、数字が全部合っていて、輪もなければ完成です。'
    }
];
