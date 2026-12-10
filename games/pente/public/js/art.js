/**
 * 絵（すべて自作の SVG）
 * 石は黒と白の丸い石（明るさで区別できる）。石の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    zoomIn: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/><path d="M10.5 7.5v6M7.5 10.5h6"/>',
    zoomOut: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/><path d="M7.5 10.5h6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>'
};

// 石（viewBox 0 0 100 100。中心 50,50、半径 46）
const STONES = {
    black: `<circle cx="50" cy="50" r="46" fill="url(#g-black)"/>
        <circle cx="50" cy="50" r="46" fill="none" stroke="#000" stroke-width="3"/>
        <ellipse cx="36" cy="27" rx="14" ry="7" fill="#fff" fill-opacity=".3" transform="rotate(-28 36 27)"/>`,
    white: `<circle cx="50" cy="50" r="46" fill="url(#g-white)"/>
        <circle cx="50" cy="50" r="46" fill="none" stroke="#7a7466" stroke-width="3"/>
        <ellipse cx="36" cy="27" rx="14" ry="7" fill="#fff" fill-opacity=".85" transform="rotate(-28 36 27)"/>`
};

const DEFS = `
    <radialGradient id="g-black" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="#6a6a6a"/><stop offset=".5" stop-color="#2a2a2a"/><stop offset="1" stop-color="#0a0a0a"/></radialGradient>
    <radialGradient id="g-white" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#eeeae0"/><stop offset="1" stop-color="#bdb7a6"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const stones = Object.entries(STONES).map(([key, body]) => `<symbol id="d-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${stones}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 石1つ（color：1 黒・2 白）
export const stoneSvg = (color, cls = '') => `<svg class="stone-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-${color === 1 ? 'black' : 'white'}"/></svg>`;

export const COLOR_NAME = { 1: '黒', 2: '白' };
