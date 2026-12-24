/**
 * 札の絵。色は、漢字の名前でも分かるようにする
 */

import { COLORS, colorOf, numberOf, cardName } from './rules.js';

export const tileBody = (card) => `<b>${numberOf(card)}</b><small>${COLORS[colorOf(card)]}</small>`;

export const tile = (card, cls = '') => `<span class="tile c${colorOf(card)} ${cls}" role="img" aria-label="${cardName(card)}">${tileBody(card)}</span>`;
