/**
 * 部族の札の絵（HTML と CSS）。部族は漢字の印でも分かるので、色が分からなくても遊べる
 */

import { TRIBES } from './lords.js';

export const tribeMark = (t) => `<span class="tribe t${t}">${TRIBES[t].mark}</span>`;

export function cardHtml(card, { cls = '' } = {}) {
    if (card.t === null) return `<span class="card monster ${cls}" role="img" aria-label="怪物">怪</span>`;
    return `<span class="card t${card.t} ${cls}" role="img" aria-label="${TRIBES[card.t].name}の${card.v}">${TRIBES[card.t].mark}<b>${card.v}</b></span>`;
}
