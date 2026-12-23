/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 押したライトと上下左右の反転・盤の端・同じライトを2回押すと戻ること・完成・ヒントを見せる
 */

import { lightsOf } from './logic.js';

const off = (size) => new Array(size * size).fill(0);

// 点灯するマスの番号の列から、問題を作る。presses は押したマス
function board(size, on, presses = [], moves = presses.length) {
    const lights = off(size);
    on.forEach(cell => { lights[cell] = 1; });
    const pressed = off(size);
    presses.forEach(cell => { pressed[cell] = 1; });
    return { puzzle: { size, lights }, state: { presses: pressed, moves } };
}

// 全部消えた盤を、指定のマスで逆に押して作った問題（最少の押し方がそのマス）
function scrambled(size, presses) {
    const pressed = off(size);
    presses.forEach(cell => { pressed[cell] = 1; });
    return { puzzle: { size, lights: lightsOf({ size, lights: off(size) }, pressed) }, state: { presses: off(size), moves: 0 } };
}

export default [
    {
        // 全部消えた盤の中央を押す：十字の5つが点く（図では点いた結果を見せる）
        ...board(3, [], [4]), highlight: [4], size: [100, 100], rule: 0,
        caption: 'ライトを押すと、そのライトと上下左右が反転します。ここでは、中央を押して十字の5つが点きました。'
    },
    {
        ...board(3, [], [0]), highlight: [0], size: [100, 100], rule: 0,
        caption: '角や端では、盤の外には何も起きません。角を押すと3つが反転します。'
    },
    {
        // 十字が点いた盤を中央で押し直す：元に戻って消える
        ...board(3, [1, 3, 4, 5, 7], [4]), highlight: [4], size: [100, 100], rule: 1, verdict: 'ok', solved: true,
        caption: '同じライトをもう一度押すと、元に戻ります。すべて消えたらクリアです。'
    },
    {
        ...board(3, [1, 3, 5, 7]), size: [100, 100], rule: 1, verdict: 'ng',
        caption: 'ライトが1つでも点いているうちは、クリアではありません。'
    },
    {
        ...scrambled(4, [5, 6]), highlight: [5, 6], size: [120, 120], rule: 2,
        caption: '上の段で点いているライトの真下（枠）を押すと、上の段が消えます。次の段も同じようにします。'
    },
    {
        ...board(5, [20, 21, 22]), highlight: [1], size: [120, 120], rule: 3,
        caption: '最下段の左の3つが残ったら、最上段の左から2つ目（枠）を押して、もう一度上から消します。'
    },
    {
        ...scrambled(4, [5, 10]), highlight: [5], size: [120, 120], rule: 1,
        caption: 'ヒントを使うと、次に押す場所が光ります。最少の手数で消せる場所です。'
    }
];
