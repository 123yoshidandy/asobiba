/**
 * 札の絵（HTML と CSS）。上の大きい数が今の向きの数、下の小さい数は逆さにしたときの数
 */

import { topOf, bottomOf } from './cards.js';

export function cardHtml(card, { cls = '', attrs = '', tag = 'span', label = '' } = {}) {
    const type = tag === 'button' ? 'type="button"' : 'role="img"';
    return `<${tag} ${type} class="card ${cls}" ${attrs} aria-label="${topOf(card)}の札（下は${bottomOf(card)}）${label}"><b>${topOf(card)}</b><small aria-hidden="true">${bottomOf(card)}</small></${tag}>`;
}
