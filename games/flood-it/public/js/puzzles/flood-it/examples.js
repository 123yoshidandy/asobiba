/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * はじめの盤（左上の領域）・塗ると広がる・手数の上限と ★・手数を使い切ると塗れない・ヒントを見せる
 * 盤は4×4・3色の小さなもの。色の番号は、0 赤・1 黄・2 緑（パレットの 1・2・3）
 */

import { startBoard, planFrom } from './logic.js';

const SMALL = [
    0, 1, 1, 2,
    0, 0, 2, 2,
    1, 0, 1, 2,
    1, 1, 1, 0
];

// 小さな盤（par は、いつもの手順の手数。limit は par + slack）
const small = (slack, cells = SMALL) => {
    const puzzle = { size: 4, colors: 3, cells, par: 0, limit: 0 };
    const plan = planFrom(startBoard(puzzle), 3);
    puzzle.par = plan.length;
    puzzle.limit = plan.length + slack;
    return { puzzle, plan };
};

const A = small(2);

export default [
    {
        puzzle: A.puzzle, state: { moves: [] }, size: [180, 200], rule: 0,
        caption: '左上のマスと、同じ色でつながったかたまり（白い枠）があなたの領域です。ここから広げていきます。'
    },
    {
        puzzle: A.puzzle, state: { moves: A.plan.slice(0, 2) }, size: [180, 200], rule: 1, verdict: 'ok',
        caption: 'パレットの色を選ぶと、領域がその色に変わり、隣り合う同じ色のマスを飲み込んで広がります。'
    },
    {
        puzzle: A.puzzle, state: { moves: A.plan }, size: [180, 200], rule: 2, verdict: 'ok', solved: true,
        caption: `${A.plan.length} 手で、盤全体が1色になりました。上限（${A.puzzle.limit} 手）以内なのでクリアです。`
    },
    {
        // 上限の 3 手を、遠回りに使い切った盤
        puzzle: { ...A.puzzle, limit: A.puzzle.par }, state: { moves: [1, 0, 1] }, size: [180, 200], rule: 2, verdict: 'ng',
        caption: '上限の手数を使い切っても、まだ1色になっていないと、クリアにはなりません。「待った」で戻れます。'
    },
    {
        puzzle: A.puzzle, state: { moves: A.plan.slice(0, 1) }, highlight: [A.plan[1]], size: [180, 200], rule: 3,
        caption: 'ヒント（電球）を押すと、次に塗ると良い色のパレットが光ります。余った手数が多いほど ★ が増えます。'
    }
];
