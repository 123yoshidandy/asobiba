/**
 * 宝の札・災いの札の絵（自作の SVG と HTML）
 * 絵は symbol としてページに一度だけ入れ、use で使い回す
 */

import { HAZARD_NAMES } from './game.js';

const sym = (id, body) => `<symbol id="${id}" viewBox="0 0 24 24">${body}</symbol>`;

const SYMBOLS = [
    sym('gem', '<path d="M6 4h12l4 6-10 11L2 10z" fill="#4fd0c0"/><path d="M2 10h20M9 4 7 10l5 11 5-11-2-6" fill="none" stroke="#0f6a60" stroke-width="1.2" stroke-linejoin="round"/>'),
    sym('chest', '<path d="M3 10c0-4 3-6 9-6s9 2 9 6z" fill="#b5793a"/><path d="M3 10h18v10H3z" fill="#8c5626"/><path d="M3 10h18M8 4.6V20M16 4.6V20" stroke="#f0c46a" stroke-width="1.5"/><path d="M10 9h4v4h-4z" fill="#f0c46a"/>'),
    sym('h-rock', '<path d="m4 20 3-9 6-3 6 5 1 7z" fill="#9a8f86"/><path d="m7 11 5 4 7-2M12 15l1 5" fill="none" stroke="#5d544d" stroke-width="1.3"/><path d="m8 2 1 4M14 2l-1 3M18 4l-2 3" stroke="#e9dccb" stroke-width="1.8" stroke-linecap="round"/>'),
    sym('h-water', '<path d="M2 9c3-4 6-4 9 0s7 3 11-1v13H2z" fill="#3f8fd0"/><path d="M2 14c3-3 6-3 9 0s7 3 11 0M2 18c3-3 6-3 9 0s7 3 11 0" fill="none" stroke="#cdeaff" stroke-width="1.6" stroke-linecap="round"/><circle cx="17" cy="4" r="1.6" fill="#8cc8f0"/>'),
    sym('h-snake', '<path d="M5 20c10 0 12-2 9-5s-8-2-8-6 4-5 8-4" fill="none" stroke="#6fbf4a" stroke-width="4" stroke-linecap="round"/><circle cx="17" cy="6" r="3.4" fill="#6fbf4a"/><circle cx="18" cy="5" r=".9" fill="#1d2a14"/><path d="M20 7.5l3 1M20 7.5l2.5 2.5" stroke="#e2574c" stroke-width="1.2" stroke-linecap="round"/>'),
    sym('h-bat', '<path d="M12 9c1-3 2-3 2-3l1 3c3-3 6-3 8-1-2 1-2 4-2 7-2-2-4-2-5 0-1-1-3-1-4 2-1-3-3-3-4-2-1-2-3-2-5 0 0-3 0-6-2-7 2-2 5-2 8 1l1-3s1 0 2 3z" fill="#a98be0"/><circle cx="10.6" cy="10.6" r=".9" fill="#2a1d45"/><circle cx="13.4" cy="10.6" r=".9" fill="#2a1d45"/>'),
    sym('h-fire', '<path d="M12 2c1 4 7 7 7 13a7 7 0 0 1-14 0c0-3 1-5 3-7 0 2 1 3 2 3 0-4 1-6 2-9z" fill="#f08a3c"/><path d="M12 11c1 2 4 4 4 7a4 4 0 0 1-8 0c0-2 2-4 4-7z" fill="#ffd25a"/>')
];

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${SYMBOLS.join('')}</svg>`;

export const icon = (id, cls = '') => `<svg class="pico ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#${id}"/></svg>`;
export const gemIcon = () => icon('gem');
export const chestIcon = () => icon('chest');
export const hazardIcon = (kind) => icon(`h-${kind}`);

export function cardHtml(card, { cls = '' } = {}) {
    if (card.type === 'treasure') {
        return `<div class="card treasure ${cls}" role="img" aria-label="宝${card.value}">${gemIcon()}<b>${card.value}</b></div>`;
    }
    return `<div class="card hazard k-${card.kind} ${cls}" role="img" aria-label="${HAZARD_NAMES[card.kind]}">${hazardIcon(card.kind)}<span>${HAZARD_NAMES[card.kind]}</span></div>`;
}
