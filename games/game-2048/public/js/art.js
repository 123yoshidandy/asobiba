/**
 * タイルと盤の絵（HTML の文字列。画面と遊び方の図が同じ部品を使う）
 * 色は数字ごとに css の .lv1〜.lv17 で決める（2 = lv1、4 = lv2、… 131072 = lv17）
 * 「フィボナッチ」は、1 = lv1、2 = lv2、3 = lv3、5 = lv4 … と数列の順
 * 「3の倍数」は、1 と 2 が専用の色（.one・.two）、3 以上は lv3 から順（3 = lv3、6 = lv4、…）
 */

import { fibRank } from './game.js';

export const tileLevel = (value) => Math.min(17, Math.max(1, Math.round(Math.log2(value || 2))));

// タイルの class（色と、桁数に合わせた字の大きさ）
export const tileClass = (value, variant = 'classic') => {
    let color = `lv${tileLevel(value)}`;
    if (variant === 'three') color = value === 1 ? 'one' : value === 2 ? 'two' : `lv${Math.min(17, Math.round(Math.log2(value / 3)) + 3)}`;
    if (variant === 'fib') color = `lv${Math.min(17, Math.max(1, fibRank(value)))}`;
    return `tile ${color} d${String(value).length}`;
};

export const tileHtml = (value, extra = '', variant = 'classic') => `<div class="${tileClass(value, variant)}${extra ? ` ${extra}` : ''}" data-value="${value}" aria-label="${value}"><span>${value}</span></div>`;

/**
 * 動かない小さな盤（遊び方の図）
 * highlight：{ <添字>: 'ok' | 'ng' | 'new' } 印を付けるマス
 */
export function staticBoardHtml(board, size, { label = '盤', highlight = {} } = {}) {
    const cells = board.map((value, i) => {
        const mark = highlight[i] ? ` mark-${highlight[i]}` : '';
        return `<div class="cell${mark}">${value ? tileHtml(value, 'static') : ''}</div>`;
    }).join('');
    return `<div class="mini-board" style="--n:${size}" role="img" aria-label="${label}">${cells}</div>`;
}

// タイトル画面の絵（大きい数が隅へ寄っていく、よい盤の例）
export const titleArtHtml = () => staticBoardHtml([
    2, 4, 8, 16,
    0, 0, 0, 32,
    0, 128, 256, 64,
    0, 2048, 1024, 512
], 4, { label: 'タイルが並んだ盤の絵' });
