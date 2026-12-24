/**
 * サイコロの絵（自作の SVG）。色のサイコロは、下に列の印と名前を付けて色だけに頼らない
 */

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

// value は 1〜6
export function dieSvg(value, cls = '') {
    const body = PIPS[value - 1].map(([x, y]) => `<circle class="pip" cx="${x}" cy="${y}" r="${value === 1 ? 12 : 9}"/>`).join('');
    return `<svg class="die-face ${cls}" viewBox="0 0 100 100" aria-hidden="true"><rect class="face" x="3" y="3" width="94" height="94" rx="20"/>${body}</svg>`;
}

export const die = (value, cls = '') => `<span class="die">${dieSvg(value, cls)}</span>`;
