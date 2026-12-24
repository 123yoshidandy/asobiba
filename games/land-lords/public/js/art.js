/**
 * 盤のマス・駒・さいころの絵（HTML と CSS）。持ち主と駒は番号と色の両方で見分ける
 */

import { SQUARES, GROUPS } from './town.js';

export const pawnHtml = (seat, cls = '') => `<span class="pawn p${seat} ${cls}">${seat + 1}</span>`;

const PIPS = [[4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
export const dieHtml = (n) => `<span class="die" role="img" aria-label="さいころの${n}">${Array.from({ length: 9 }, (_, i) => `<i class="${PIPS[n - 1].includes(i) ? 'on' : ''}"></i>`).join('')}</span>`;

// 外周のマスの位置（7×7 の格子）。0 は右下で、時計回り
export function cellPlace(i) {
    if (i <= 6) return [7, 7 - i];
    if (i <= 12) return [7 - (i - 6), 1];
    if (i <= 18) return [1, 1 + (i - 12)];
    return [1 + (i - 18), 7];
}

export function cellHtml(i, { owner = null, houses = 0, pawns = [], cls = '', tag = 'button' } = {}) {
    const s = SQUARES[i];
    const [row, col] = cellPlace(i);
    const band = s.type === 'land' ? `<span class="band" style="background:${GROUPS[s.group].color}">${GROUPS[s.group].name}</span>` : '';
    const own = owner === null ? '' : `<span class="own p${owner}">${owner + 1}${'▲'.repeat(houses)}</span>`;
    const label = `${s.name}${s.type === 'land' ? `（${GROUPS[s.group].name}の組）` : ''}${owner === null ? '' : `、${owner + 1}番の土地`}`;
    const attrs = tag === 'button' ? `type="button" data-square="${i}" aria-label="${label}"` : '';
    return `<${tag} class="cell t-${s.type} ${owner === null ? '' : `owned o${owner}`} ${cls}" style="grid-area:${row}/${col}" ${attrs}>${band}<span class="c-name">${s.name}</span>${own}<span class="c-pawns">${pawns.map(p => pawnHtml(p, 'mini')).join('')}</span></${tag}>`;
}
