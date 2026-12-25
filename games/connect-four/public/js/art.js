/**
 * 絵（すべて自作の SVG）
 * コマは赤と黄の丸いコマ（3人のときは緑も）。色だけで区別しないよう、赤は二重の輪、黄は真ん中の点、緑は四角を入れる
 * コマの絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

// コマ（viewBox 0 0 100 100。中心 50,50、半径 46）
const DISCS = {
    red: `<circle cx="50" cy="50" r="46" fill="url(#g-red)"/>
        <circle cx="50" cy="50" r="46" fill="none" stroke="#7d1219" stroke-width="3"/>
        <circle cx="50" cy="50" r="27" fill="none" stroke="#8f1620" stroke-width="9"/>
        <ellipse cx="36" cy="26" rx="14" ry="7" fill="#fff" fill-opacity=".35" transform="rotate(-28 36 26)"/>`,
    yellow: `<circle cx="50" cy="50" r="46" fill="url(#g-yellow)"/>
        <circle cx="50" cy="50" r="46" fill="none" stroke="#9a6d00" stroke-width="3"/>
        <circle cx="50" cy="50" r="13" fill="#b07a00"/>
        <ellipse cx="36" cy="26" rx="14" ry="7" fill="#fff" fill-opacity=".45" transform="rotate(-28 36 26)"/>`,
    green: `<circle cx="50" cy="50" r="46" fill="url(#g-green)"/>
        <circle cx="50" cy="50" r="46" fill="none" stroke="#0d5c34" stroke-width="3"/>
        <rect x="32" y="32" width="36" height="36" rx="5" fill="none" stroke="#0f6b3d" stroke-width="9" transform="rotate(45 50 50)"/>
        <ellipse cx="36" cy="26" rx="14" ry="7" fill="#fff" fill-opacity=".4" transform="rotate(-28 36 26)"/>`
};

const DEFS = `
    <radialGradient id="g-red" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="#ff6b6b"/><stop offset=".55" stop-color="#e0262f"/><stop offset="1" stop-color="#a3121b"/></radialGradient>
    <radialGradient id="g-yellow" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="#fff2a0"/><stop offset=".55" stop-color="#ffd21f"/><stop offset="1" stop-color="#d9a000"/></radialGradient>
    <radialGradient id="g-green" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="#8df0b4"/><stop offset=".55" stop-color="#27b86a"/><stop offset="1" stop-color="#127a43"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const discs = Object.entries(DISCS).map(([key, body]) => `<symbol id="d-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${discs}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// コマ1つ（color：1 赤・2 黄・3 緑）
export const discSvg = (color, cls = '') => `<svg class="disc-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-${['red', 'yellow', 'green'][color - 1]}"/></svg>`;

export const COLOR_NAME = { 1: '赤', 2: '黄', 3: '緑' };
