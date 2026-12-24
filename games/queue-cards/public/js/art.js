/**
 * 札の絵（HTML と CSS）。色は印（●▲■◆★✚）でも見分けられる
 */

import { colorOf, valueOf, cardName, COLOR_MARKS } from './game.js';

export function cardHtml(card, { cls = '', attrs = '', tag = 'span', label = '' } = {}) {
    const type = tag === 'button' ? 'type="button"' : 'role="img"';
    return `<${tag} ${type} class="card c${colorOf(card)} ${cls}" ${attrs} aria-label="${cardName(card)}の札${label}"><b>${valueOf(card)}</b><i aria-hidden="true">${COLOR_MARKS[colorOf(card)]}</i></${tag}>`;
}
