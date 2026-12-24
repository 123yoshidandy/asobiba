/**
 * サイコロの絵（自作の SVG）と、席の印（色だけでなく形でも見分ける）
 */

export const MARKS = ['●', '▲', '■', '◆', '★'];

const L = 27;
const M = 50;
const R = 73;
const PIPS = [
    [[M, M]],
    [[R, L], [L, R]],
    [[R, L], [M, M], [L, R]],
    [[L, L], [R, L], [L, R], [R, R]],
    [[L, L], [R, L], [M, M], [L, R], [R, R]],
    [[L, L], [R, L], [L, M], [R, M], [L, R], [R, R]]
];

// face は 0〜5
export function dieSvg(face, cls = '') {
    const body = PIPS[face].map(([x, y]) => `<circle class="pip" cx="${x}" cy="${y}" r="${face === 0 ? 12 : 9}"/>`).join('');
    return `<svg class="die-face ${cls}" viewBox="0 0 100 100" aria-hidden="true"><rect class="face" x="3" y="3" width="94" height="94" rx="20"/>${body}</svg>`;
}

export const die = (face, cls = '') => `<span class="die">${dieSvg(face, cls)}</span>`;

// who が人数と同じなら、白（だれのものでもない）
export const markHtml = (who, players, text = '', cls = '', label = '') => (who >= players
    ? `<span class="mark mw ${cls}" ${label ? `role="img" aria-label="${label}"` : ''}>白${text}</span>`
    : `<span class="mark m${who} ${cls}" ${label ? `role="img" aria-label="${label}"` : ''}>${MARKS[who]}${text}</span>`);
