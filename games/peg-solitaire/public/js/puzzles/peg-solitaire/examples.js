/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 飛び越える手・取り除かれること・斜めには飛べないこと・動けなくなる失敗・1個で完成・盤いっぱいの問題・フランス式・ヒントを見せる
 * 穴の番号は、7×7 の格子の行 * 7 + 列（中央は 24）
 */

import { fullBoard } from './logic.js';

const english = (pegs, moves = []) => ({ puzzle: { board: 'english', pegs }, state: { moves } });

export default [
    {
        // 左の駒が、真ん中の駒を飛び越して、右の穴に入る
        ...english([22, 23, 16, 30]), highlight: [22, 24], size: [150, 150], rule: 0,
        caption: '駒を選び、となりの駒を飛び越した先の空き穴を押します。ここでは、左の駒が真ん中の駒を飛び越して、右の穴に入ります。'
    },
    {
        ...english([22, 23, 16, 30], [[22, 24]]), size: [150, 150], rule: 0,
        caption: '飛び越された駒は取り除かれ、駒が1つ減ります。'
    },
    {
        // 斜めにとなり合う駒と、その先の空き穴
        ...english([16, 24]), size: [150, 150], rule: 0, verdict: 'ng',
        caption: '斜めには飛べません。縦か横だけです。'
    },
    {
        // 駒がはなれていて、どれも飛べない
        ...english([10, 24, 38]), size: [150, 150], rule: 1, verdict: 'ng',
        caption: 'どの駒も飛べなくなって、3個残りました。これは失敗です。「待った」や「最初から」でやり直します。'
    },
    {
        ...english([22, 23], [[22, 24]]), size: [150, 150], rule: 1, verdict: 'ok', solved: true,
        caption: '駒が最後の1個になれば、クリアです。'
    },
    {
        puzzle: fullBoard('english', 24), state: { moves: [] }, highlight: [24], size: [168, 168], rule: 2,
        caption: '盤いっぱいの問題は、ひとつだけ穴のあいた盤から始まります。最後の1個がその穴に入ると「ぴったり」です。'
    },
    {
        puzzle: fullBoard('french', 46), state: { moves: [] }, highlight: [46], size: [168, 168], rule: 3,
        caption: 'フランス式は37穴で、盤の角が丸くなっています。むずかしいの問題に使います。'
    },
    {
        // ヒント：飛ぶ駒と行き先が光る
        ...english([10, 17, 24, 30, 31]), highlight: [10, 24], size: [150, 150], rule: 3,
        caption: 'ヒント（電球）を押すと、次に飛ぶ駒と行き先が光ります。1個にできる手順の1手です。'
    }
];
