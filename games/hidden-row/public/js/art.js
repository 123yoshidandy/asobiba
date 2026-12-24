/**
 * 札の絵（HTML と CSS）：黒と白の数字の札。伏せた札は？
 */

import { BLACK, colorName } from './game.js';

export const colorClass = (color) => (color === BLACK ? 'black' : 'white');

// value が null なら伏せ札。tag は button にするとき
export function tileHtml(color, value, { cls = '', attrs = '', tag = 'span', label = '' } = {}) {
    const text = label || `${colorName(color)}の${value === null ? '伏せ札' : value}`;
    const role = tag === 'span' ? 'role="img"' : 'type="button"';
    return `<${tag} class="tile ${colorClass(color)} ${value === null ? 'hidden-tile' : ''} ${cls}" ${attrs} ${role} aria-label="${text}"><b>${value === null ? '?' : value}</b></${tag}>`;
}
