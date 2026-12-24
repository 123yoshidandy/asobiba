/**
 * 魚の絵（HTML と CSS）。名前の文字で見分け、川の魚は丸、海の魚は角ばった札。肉食は赤いふち（名前の読み上げにも入れる）
 */

import { SPECIES, WATER_NAMES } from './fish.js';

export const fishLabel = (id) => {
    const s = SPECIES[id];
    return `${s.name}（${WATER_NAMES[s.water]}${s.predator ? '・肉食' : ''}・大きさ${s.size}・人気${s.appeal}）`;
};

export function fishHtml(id, { tag = 'span', cls = '', attrs = '' } = {}) {
    const s = SPECIES[id];
    const type = tag === 'button' ? 'type="button"' : 'role="img"';
    return `<${tag} ${type} class="fish ${s.water} ${s.predator ? 'predator' : ''} ${cls}" ${attrs} aria-label="${fishLabel(id)}">${s.name}</${tag}>`;
}
