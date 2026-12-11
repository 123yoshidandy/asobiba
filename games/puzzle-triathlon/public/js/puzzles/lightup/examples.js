// games/lightup からコピーしたファイル。ここでは直さず、games/lightup で直してから同期する
/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 照らす範囲・照らし合う明かり・黒いマスの数字・完成を見せる
 */

import { WHITE, BLOCK, EMPTY, LIGHT, DOT } from './logic.js';

// 1行ずつの文字から、問題と状態を作る（. 白マス・# 黒マス・0〜4 数字の黒マス・L 明かり・* 明かりを置かない印）
function board(...rows) {
    const chars = rows.join('').split('');
    const grid = chars.map(ch => (ch === '#' ? BLOCK : /\d/.test(ch) ? Number(ch) : WHITE));
    const cells = chars.map(ch => ({ L: LIGHT, '*': DOT })[ch] ?? EMPTY);
    return { puzzle: { width: rows[0].length, height: rows.length, grid }, state: { cells } };
}

export default [
    {
        ...board('..#..', '.....', '#.L..', '....#', '.....'), rule: 0,
        caption: '明かりは、たて・よこに、黒いマスか盤面の端まで照らします。'
    },
    {
        ...board('.L#..', '.....', '#.L.L', '....#', '.....'), rule: 1, verdict: 'ng',
        caption: '間に黒いマスがない2つの明かりは、照らし合うので置けません。'
    },
    {
        ...board('.L#L.', '.....', '#.L..', '....#', '.....'), rule: 1, verdict: 'ok',
        caption: '間に黒いマスがあれば、同じ行や列に置いてかまいません。'
    },
    {
        ...board('.L.', 'L2*', '.*.'), size: [96, 96], rule: 1, verdict: 'ok',
        caption: '数字の 2：上下左右の明かりが、ちょうど2つ。'
    },
    {
        ...board('.L.', 'L1.', '...'), size: [96, 96], rule: 1, verdict: 'ng',
        caption: '数字の 1 のまわりに、明かりが2つあるのでだめです。'
    },
    {
        ...board('.L..', '.1#L', 'L...', '.L.0'), size: [110, 110], rule: 1, verdict: 'ok', solved: true,
        caption: 'すべての白いマスが照らされ、数字も合うと完成です。'
    }
];
