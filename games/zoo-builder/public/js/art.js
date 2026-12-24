/**
 * タイルと園の絵（HTML と CSS）。動物と施設は漢字の印なので、色が分からなくても遊べる
 */

import { ANIMALS, FACILITIES, SIZE, neighbors, posName } from './zoo.js';

export const tileKey = (tile) => (tile.kind === 'animal' ? `a${tile.id}` : tile.kind);
const info = (tile) => (tile.kind === 'animal' ? ANIMALS[tile.id] : FACILITIES[tile.kind]);

export const tileHtml = (tile, cls = '') => `<span class="tile ${tileKey(tile)} ${cls}" role="img" aria-label="${info(tile).name}">${info(tile).mark}</span>`;

// マスの中身の呼び名
export function cellName(v) {
    if (!v) return '更地';
    if (v.facility) return FACILITIES[v.facility].name;
    return v.animal === null ? '囲いの空き' : `囲いの${ANIMALS[v.animal].name}`;
}

// 囲いのふち（となりが同じ囲いでない辺）に柵の線を引くための class
export function fenceClass(grid, cell) {
    const v = grid[cell];
    if (v?.area === undefined) return '';
    const x = cell % SIZE;
    const sides = { l: x > 0 ? cell - 1 : null, r: x < SIZE - 1 ? cell + 1 : null, t: cell >= SIZE ? cell - SIZE : null, b: neighbors(cell).includes(cell + SIZE) ? cell + SIZE : null };
    return `pen ${Object.entries(sides).filter(([, n]) => n === null || grid[n]?.area !== v.area).map(([k]) => `f${k}`).join(' ')}`;
}

export function cellHtml(grid, cell, { tag = 'span', cls = '', attrs = '', note = '' } = {}) {
    const v = grid[cell];
    const tile = v?.facility ? { kind: v.facility } : v && v.animal !== null ? { kind: 'animal', id: v.animal } : null;
    const type = tag === 'button' ? 'type="button"' : 'role="img"';
    return `<${tag} ${type} class="cell ${fenceClass(grid, cell)} ${tile ? tileKey(tile) : ''} ${cls}" ${attrs} aria-label="${posName(cell)}：${cellName(v)}${note ? `（柵${note}本）` : ''}">${tile ? info(tile).mark : note}</${tag}>`;
}
