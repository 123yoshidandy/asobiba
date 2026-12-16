/**
 * 札とチップの絵（自作の HTML と CSS）
 * 札は、スートのない数字札（A・2〜10・J・Q・K）。強さの目安が一目でわかるように、数字の範囲で色を分ける
 *   弱い（2〜5）：青緑 / ふつう（6〜9）：藍 / 強い（10〜K）：赤茶 / いちばん強い（A）：金
 * 自分の札は裏向き（？）で出す。ほかの人の札は表
 */

import { cardLabel } from './game.js';

// 札の強さの区分（色分けと、aria-label の説明に使う）
export function toneOf(card) {
    if (card === 1) return 'ace';
    if (card >= 10) return 'high';
    if (card >= 6) return 'mid';
    return 'low';
}

export const cardName = (card) => `${cardLabel(card)}の札`;

// 札の表。左上と右下に数字、真ん中に大きく数字（10 は少し小さく）
export function cardHtml(card, { cls = '', attrs = '' } = {}) {
    const label = cardLabel(card);
    return `<div class="card face-up ${toneOf(card)} ${label.length > 1 ? 'two' : ''} ${cls}" data-card="${card}" ${attrs} role="img" aria-label="${cardName(card)}">
        <span class="corner"><b>${label}</b></span>
        <span class="big">${label}</span>
        <span class="corner low-right"><b>${label}</b></span>
    </div>`;
}

// 札の裏（見えない札）。mine なら、自分の額の札：大きな？を出す
export const backHtml = ({ cls = '', attrs = '', mark = false } = {}) => `<div class="card back ${cls}" ${attrs}>${mark ? '<span class="qmark" aria-hidden="true">?</span>' : ''}</div>`;

// 札の空き（まだ配られていない所）
export const slotHtml = (cls = '') => `<div class="card slot ${cls}" aria-hidden="true"></div>`;

// チップの絵（色は額で変わる）
export const chipHtml = ({ tone = 'red', cls = '' } = {}) => `<span class="chip ${tone} ${cls}" aria-hidden="true"></span>`;
export const chipTone = (amount) => (amount >= 50 ? 'black' : amount >= 20 ? 'blue' : amount >= 10 ? 'green' : 'red');

// ディーラーボタン
export const dealerButton = () => '<span class="tag dealer" title="ディーラーボタン">D</span>';
