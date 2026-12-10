/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 動く・押す・押せない（壁・2つ続け）・すみに押しこむ失敗・ヒント
 * マスの番号は、行 * 幅 + 列（光らせるマスに使う。幅は、いちばん長い行の長さ）
 */

import { puzzleOf } from './logic.js';

const room = (rows) => puzzleOf(rows);

export default [
    {
        // 自分(8)の右に、荷物(10)と置き場(12)
        puzzle: room(['#######', '#@ $ .#', '#######']), state: { moves: '' }, highlight: [8, 9], size: [168, 72], rule: 0,
        caption: '盤をなぞるか、矢印ボタンやキーで、1マスずつ動きます。荷物に向かって動くと、荷物を押します。'
    },
    {
        puzzle: room(['#######', '#@ $ .#', '#######']), state: { moves: 'rrr' }, size: [168, 72], rule: 0, verdict: 'ok', solved: true,
        caption: '押した荷物は、押した向きに1マス進みます。置き場の上に乗ると、荷物の色が変わります。'
    },
    {
        // 荷物(8)の先が壁
        puzzle: room(['######', '#@$#.#', '######']), state: { moves: '' }, highlight: [8], size: [150, 75], rule: 1, verdict: 'ng',
        caption: '荷物の先が壁のときは、押せません。荷物を引くこともできません。'
    },
    {
        // 荷物が2つ並んでいる
        puzzle: room(['########', '#@$$ ..#', '########']), state: { moves: '' }, highlight: [10, 11], size: [176, 66], rule: 1, verdict: 'ng',
        caption: '荷物を2つ続けて押すことはできません。'
    },
    {
        // 荷物(8)が左上のすみ
        puzzle: room(['#######', '#$  . #', '#  @  #', '#######']), state: { moves: '' }, highlight: [8], size: [147, 84], rule: 2, verdict: 'ng',
        caption: '荷物を壁のすみに押しこむと、もう動かせません。そうなったら「待った」で戻ります。'
    },
    {
        // 自分(8)の右へ進む
        puzzle: room(['#######', '#@  $.#', '#     #', '#######']), state: { moves: '' }, highlight: [8, 9], size: [147, 84], rule: 3,
        caption: 'ヒント（電球）を押すと、次に動くマスが光ります。全部運べる手順の、最初の1手です。'
    }
];
