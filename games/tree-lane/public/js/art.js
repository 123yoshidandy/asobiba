/**
 * 木の札の絵。色は、漢字の名前でも分かるようにする
 */

import { SPECIES, speciesOf, numberOf, cardName } from './rules.js';

export const treeBody = (card) => `<b>${numberOf(card)}</b><small>${SPECIES[speciesOf(card)]}</small>`;

export const tree = (card, cls = '', style = '') => `<span class="tree s${speciesOf(card)} ${cls}" role="img" aria-label="${cardName(card)}" ${style ? `style="${style}"` : ''}>${treeBody(card)}</span>`;
