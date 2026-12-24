/** 通路の板・宝の札・こまの絵（どれも自前の図） */

import { TREASURE_NAMES, openings } from './game.js';

// 席の色と印（色だけに頼らず、形でも見分ける）
export const SEATS = [
    { color: '#e5484d', mark: '●' },
    { color: '#3b82f6', mark: '▲' },
    { color: '#22a352', mark: '■' },
    { color: '#f0a500', mark: '◆' }
];

const ARMS = { 1: 'x="3" y="0" width="4" height="3.2"', 2: 'x="6.8" y="3" width="3.2" height="4"', 4: 'x="3" y="6.8" width="4" height="3.2"', 8: 'x="0" y="3" width="3.2" height="4"' };

export function tileSvg(tile) {
    const mask = openings(tile);
    const path = [1, 2, 4, 8].filter((bit) => mask & bit).map((bit) => `<rect ${ARMS[bit]}/>`).join('');
    const gem = tile.treasure === null ? '' : `<circle class="gem" cx="5" cy="5" r="2.9"/><text class="gem-name" x="5" y="5">${TREASURE_NAMES[tile.treasure]}</text>`;
    return `<svg viewBox="0 0 10 10" aria-hidden="true"><rect class="wall" width="10" height="10"/><g class="road"><rect x="3" y="3" width="4" height="4"/>${path}</g>${gem}</svg>`;
}

export const gemHtml = (id) => `<span class="gem-chip">${TREASURE_NAMES[id]}</span>`;
export const homeHtml = (seat) => `<span class="home" style="--seat:${SEATS[seat].color}">${SEATS[seat].mark}</span>`;
export const pawnHtml = (seat) => `<span class="pawn" style="--seat:${SEATS[seat].color}">${SEATS[seat].mark}</span>`;
