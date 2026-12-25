/**
 * 絵（すべて自作の SVG）
 * 石は黒と白の丸い石（4人の盤は赤と青も）。色だけで区別しないよう、黒は真ん中の点、白は内側の輪、赤は三角、青は四角を入れる
 * 石の絵は symbol として一度だけページに入れ、use で使い回す
 */

// 回す矢印は、右側にすき間のある円と、右上の矢じり（時計回り）。反時計回りは左右を入れ替える
const CW = '<path d="M18.1 15.5A7 7 0 1 1 16.5 6.6"/><path d="M11.8 6.6L16.5 6.6L15.7 2"/>';

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    cw: CW,
    ccw: `<g transform="translate(24 0) scale(-1 1)">${CW}</g>`
};

// 石（viewBox 0 0 100 100。中心 50,50、半径 46）
const STONES = {
    black: `<circle cx="50" cy="50" r="46" fill="url(#g-black)"/>
        <circle cx="50" cy="50" r="46" fill="none" stroke="#050507" stroke-width="3"/>
        <circle cx="50" cy="50" r="12" fill="#6b6f86"/>
        <ellipse cx="36" cy="26" rx="14" ry="7" fill="#fff" fill-opacity=".32" transform="rotate(-28 36 26)"/>`,
    white: `<circle cx="50" cy="50" r="46" fill="url(#g-white)"/>
        <circle cx="50" cy="50" r="46" fill="none" stroke="#8f8571" stroke-width="3"/>
        <circle cx="50" cy="50" r="27" fill="none" stroke="#b9ad93" stroke-width="7"/>
        <ellipse cx="36" cy="26" rx="14" ry="7" fill="#fff" fill-opacity=".7" transform="rotate(-28 36 26)"/>`,
    red: `<circle cx="50" cy="50" r="46" fill="url(#g-red)"/>
        <circle cx="50" cy="50" r="46" fill="none" stroke="#4d0b06" stroke-width="3"/>
        <path d="M50 30L68 62H32Z" fill="#ffd9d2"/>
        <ellipse cx="36" cy="26" rx="14" ry="7" fill="#fff" fill-opacity=".4" transform="rotate(-28 36 26)"/>`,
    blue: `<circle cx="50" cy="50" r="46" fill="url(#g-blue)"/>
        <circle cx="50" cy="50" r="46" fill="none" stroke="#06214d" stroke-width="3"/>
        <rect x="35" y="35" width="30" height="30" rx="3" fill="#d6e8ff"/>
        <ellipse cx="36" cy="26" rx="14" ry="7" fill="#fff" fill-opacity=".4" transform="rotate(-28 36 26)"/>`
};

// 色の番号（1〜4）から、石の絵の名前
export const STONE_KEYS = [null, 'black', 'white', 'red', 'blue'];

const DEFS = `
    <radialGradient id="g-black" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="#5a5e78"/><stop offset=".5" stop-color="#23253a"/><stop offset="1" stop-color="#0a0b14"/></radialGradient>
    <radialGradient id="g-white" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#f1e8d2"/><stop offset="1" stop-color="#cfc2a3"/></radialGradient>
    <radialGradient id="g-red" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="#ff7a66"/><stop offset=".55" stop-color="#d32f1e"/><stop offset="1" stop-color="#7a140b"/></radialGradient>
    <radialGradient id="g-blue" cx=".38" cy=".32" r=".85"><stop offset="0" stop-color="#6fb1ff"/><stop offset=".55" stop-color="#1f66d0"/><stop offset="1" stop-color="#0b316f"/></radialGradient>
    <linearGradient id="g-plate" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e2b273"/><stop offset="1" stop-color="#b9854a"/></linearGradient>
    <radialGradient id="g-hole" cx=".5" cy=".42" r=".6"><stop offset="0" stop-color="#6d4824"/><stop offset="1" stop-color="#8a6034"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const stones = Object.entries(STONES).map(([key, body]) => `<symbol id="d-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${stones}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 石1つ（color：1 黒・2 白・3 赤・4 青）
export const stoneSvg = (color, cls = '') => `<svg class="stone-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-${STONE_KEYS[color]}"/></svg>`;

export const COLOR_NAME = { 1: '黒', 2: '白', 3: '赤', 4: '青' };
