/**
 * ホテルと盤のマスの絵（HTML と CSS）。ホテルはひらがなの印と色で見分けるので、色が分からなくても遊べる
 */

import { HOTELS, LONE, SAFE_SIZE, posName } from './hotel.js';

export const badgeHtml = (hotel, cls = '') => `<span class="badge h${hotel} ${cls}" role="img" aria-label="${HOTELS[hotel].name}ホテル">${HOTELS[hotel].mark}</span>`;

export function cellHtml(value, cell, { tag = 'span', cls = '', attrs = '', size = 0 } = {}) {
    const hotel = value !== null && value !== LONE;
    const kind = value === null ? '' : value === LONE ? 'lone' : `hotel h${value} ${size >= SAFE_SIZE ? 'safe' : ''}`;
    const name = value === null ? '空き地' : value === LONE ? '土地' : `${HOTELS[value].name}ホテル${size >= SAFE_SIZE ? '（合併されない）' : ''}`;
    const mark = hotel ? HOTELS[value].mark : value === LONE ? '■' : posName(cell);
    const type = tag === 'button' ? 'type="button"' : 'role="img"';
    return `<${tag} ${type} class="cell ${kind} ${cls}" ${attrs} aria-label="${posName(cell)}：${name}">${mark}</${tag}>`;
}
