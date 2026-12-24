/**
 * ホテルと盤のマスの絵（HTML と CSS）。ホテルはひらがなの印と色で見分けるので、色が分からなくても遊べる
 */

import { HOTELS, LONE, SAFE_SIZE, COLS, neighbors, posName } from './hotel.js';

export const badgeHtml = (hotel, cls = '') => `<span class="badge h${hotel} ${cls}" role="img" aria-label="${HOTELS[hotel].name}ホテル">${HOTELS[hotel].mark}</span>`;

const LOCK = '<svg class="lock" viewBox="0 0 10 12" aria-hidden="true"><path d="M2.5 6V3.8a2.5 2.5 0 0 1 5 0V6" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="1" y="5.5" width="8" height="6" rx="1.2" fill="currentColor"/></svg>';

/**
 * 同じホテルがとなりにある向き（ju・jd・jl・jr、右下までの四角は jq）。つながりを1つの建物に見せる
 * cols は盤の横のマス数
 */
export function joinsOf(grid, cell, cols = COLS) {
    const value = grid[cell];
    if (value === null || value === LONE) return '';
    const same = (c) => grid[c] === value;
    const around = cols === COLS ? neighbors(cell) : [cell - cols, cell + cols, cell % cols ? cell - 1 : -1, (cell + 1) % cols ? cell + 1 : -1];
    const has = (c) => around.includes(c) && same(c);
    const right = has(cell + 1);
    const down = has(cell + cols);
    return [has(cell - cols) && 'ju', down && 'jd', has(cell - 1) && 'jl', right && 'jr', right && down && same(cell + cols + 1) && 'jq'].filter(Boolean).join(' ');
}

export function cellHtml(value, cell, { tag = 'span', cls = '', attrs = '', size = 0 } = {}) {
    const hotel = value !== null && value !== LONE;
    const safe = hotel && size >= SAFE_SIZE;
    const kind = value === null ? '' : value === LONE ? 'lone' : `hotel h${value} ${safe ? 'safe' : ''}`;
    const name = value === null ? '空き地' : value === LONE ? '土地' : `${HOTELS[value].name}ホテル${safe ? '（合併されない）' : ''}`;
    const mark = hotel ? HOTELS[value].mark + (safe ? LOCK : '') : value === LONE ? '■' : posName(cell);
    const type = tag === 'button' ? 'type="button"' : 'role="img"';
    return `<${tag} ${type} class="cell ${kind} ${cls}" ${attrs} aria-label="${posName(cell)}：${name}">${mark}</${tag}>`;
}
