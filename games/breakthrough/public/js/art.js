/**
 * 絵（すべて自作の SVG）
 * 駒は橙と紫の丸い駒。色だけで区別しないよう、橙は山形が1本、紫は山形が2本（進む向きを指す。画面で上へ進む駒は上向き、下へ進む駒は下向き）
 * 駒の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

// 駒（viewBox 0 0 100 100。中心 50,50、半径 44）。山形は別の symbol（向きを変えて重ねる）
const PIECES = {
    orange: `<circle cx="50" cy="52" r="44" fill="#000" fill-opacity=".22"/>
        <circle cx="50" cy="50" r="44" fill="url(#g-orange)"/>
        <circle cx="50" cy="50" r="44" fill="none" stroke="#7a3504" stroke-width="4"/>
        <circle cx="50" cy="50" r="34" fill="none" stroke="#ffd9a6" stroke-opacity=".55" stroke-width="2.5"/>
        <ellipse cx="36" cy="25" rx="14" ry="6.5" fill="#fff" fill-opacity=".38" transform="rotate(-28 36 25)"/>`,
    violet: `<circle cx="50" cy="52" r="44" fill="#000" fill-opacity=".22"/>
        <circle cx="50" cy="50" r="44" fill="url(#g-violet)"/>
        <circle cx="50" cy="50" r="44" fill="none" stroke="#2a1466" stroke-width="4"/>
        <circle cx="50" cy="50" r="34" fill="none" stroke="#e0d2ff" stroke-opacity=".5" stroke-width="2.5"/>
        <ellipse cx="36" cy="25" rx="14" ry="6.5" fill="#fff" fill-opacity=".4" transform="rotate(-28 36 25)"/>`,
    chev1: '<path d="M30 58L50 36l20 22" fill="none" stroke="#fff4dc" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>',
    chev2: '<path d="M30 46L50 26l20 20M30 70L50 50l20 20" fill="none" stroke="#f3ecff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>'
};

const DEFS = `
    <radialGradient id="g-orange" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#ffc47a"/><stop offset=".55" stop-color="#f27d14"/><stop offset="1" stop-color="#b9530a"/></radialGradient>
    <radialGradient id="g-violet" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#cdb0ff"/><stop offset=".55" stop-color="#7d4de6"/><stop offset="1" stop-color="#46279a"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pieces = Object.entries(PIECES).map(([key, body]) => `<symbol id="d-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pieces}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 駒1つ（color：1 橙・2 紫。山形は上向き）
export const pieceSvg = (color, cls = '') => `<svg class="piece-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-${color === 1 ? 'orange' : 'violet'}"/><use href="#d-${color === 1 ? 'chev1' : 'chev2'}"/></svg>`;

export const COLOR_NAME = { 1: '橙', 2: '紫' };
