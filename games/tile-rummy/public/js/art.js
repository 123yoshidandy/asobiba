/**
 * タイルの絵（自作の HTML と CSS）
 * 色は、見分けやすいように記号（●■▲◆）も添える。ジョーカーは星。数字と記号の大きさは、タイルの幅に合わせる（cqw）
 */

import { isJoker, colorOf, numberOf, COLOR_NAMES } from './game.js';

export const COLOR_MARKS = { R: '●', B: '■', G: '▲', O: '◆' };

export const tileName = (tile) => (isJoker(tile) ? 'ジョーカー' : `${COLOR_NAMES[colorOf(tile)]}の${numberOf(tile)}`);

/**
 * タイル1枚。value は、ジョーカーが組の中で表す数字（見せたいときだけ）
 * クラス：tile・c-R など。cls に picked・fresh・bad などを足す
 */
export function tileHtml(tile, { cls = '', attrs = '', value = null, tag = 'div' } = {}) {
    if (isJoker(tile)) {
        return `<${tag} class="tile joker ${cls}" data-tile="${tile}" ${attrs} aria-label="ジョーカー${value ? `（${value}）` : ''}"><b class="t-star">★</b>${value ? `<i class="t-value">${value}</i>` : '<i class="t-value">J</i>'}</${tag}>`;
    }
    const color = colorOf(tile);
    return `<${tag} class="tile c-${color} ${cls}" data-tile="${tile}" ${attrs} aria-label="${tileName(tile)}"><b class="t-num">${numberOf(tile)}</b><i class="t-mark">${COLOR_MARKS[color]}</i></${tag}>`;
}

// 伏せたタイル（相手の手札の枚数を、重ねて見せる）
export const backHtml = (cls = '') => `<div class="tile back ${cls}" aria-hidden="true"></div>`;
