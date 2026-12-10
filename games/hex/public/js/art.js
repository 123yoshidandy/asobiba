/**
 * 絵（すべて自作の SVG）
 * 石は赤と青の丸い石。色だけで区別しないよう、赤は二重の輪、青は真ん中の点を入れる
 * 石の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    swap: '<path d="M4 8h14"/><path d="M14 4l4 4-4 4"/><path d="M20 16H6"/><path d="M10 12l-4 4 4 4"/>'
};

// 石（viewBox 0 0 100 100。中心 50,50、半径 46）
const STONES = {
    red: `<circle cx="50" cy="50" r="46" fill="url(#g-red)"/>
        <circle cx="50" cy="50" r="46" fill="none" stroke="#7d1219" stroke-width="3"/>
        <circle cx="50" cy="50" r="27" fill="none" stroke="#8f1620" stroke-width="9"/>
        <ellipse cx="36" cy="26" rx="14" ry="7" fill="#fff" fill-opacity=".35" transform="rotate(-28 36 26)"/>`,
    blue: `<circle cx="50" cy="50" r="46" fill="url(#g-blue)"/>
        <circle cx="50" cy="50" r="46" fill="none" stroke="#0f2f73" stroke-width="3"/>
        <circle cx="50" cy="50" r="13" fill="#0f3a8c"/>
        <ellipse cx="36" cy="26" rx="14" ry="7" fill="#fff" fill-opacity=".4" transform="rotate(-28 36 26)"/>`
};

const DEFS = `
    <radialGradient id="g-red" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="#ff7a6e"/><stop offset=".55" stop-color="#e0262f"/><stop offset="1" stop-color="#a3121b"/></radialGradient>
    <radialGradient id="g-blue" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="#8fc0ff"/><stop offset=".55" stop-color="#2f76e6"/><stop offset="1" stop-color="#1448a8"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const stones = Object.entries(STONES).map(([key, body]) => `<symbol id="d-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${stones}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 石1つ（color：1 赤・2 青）
export const stoneSvg = (color, cls = '') => `<svg class="stone-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-${color === 1 ? 'red' : 'blue'}"/></svg>`;

export const COLOR_NAME = { 1: '赤', 2: '青' };
