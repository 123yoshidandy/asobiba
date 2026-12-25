/**
 * 絵（すべて自作の SVG）
 * 駒は赤と白の丸い駒で、同心の縁取りと光で立体感を付ける。キングは金の冠を載せる
 * 駒の絵は symbol として一度だけページに入れ、use で使い回す（番号は rules.js の駒と同じ：1 赤・2 白・3 赤のキング・4 白のキング）
 */

const ICONS = {
    flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
    draw: '<circle cx="12" cy="12" r="9"/><path d="M8 10h8M8 14h8"/>',
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

// 駒（viewBox 0 0 100 100。中心 50,50、半径 44。下に影）
const disc = (face, ring, hi) => `<ellipse cx="50" cy="57" rx="44" ry="41" fill="rgba(0,0,0,.42)"/>
        <circle cx="50" cy="50" r="44" fill="url(#g-${face})"/>
        <circle cx="50" cy="50" r="43" fill="none" stroke="${ring}" stroke-width="2"/>
        <circle cx="50" cy="50" r="30" fill="none" stroke="${ring}" stroke-width="2.4" opacity=".8"/>
        <ellipse cx="38" cy="30" rx="19" ry="10" fill="url(#g-hi-${hi})" transform="rotate(-24 38 30)"/>`;
const crown = (fill, edge) => `<path d="M29 63L25 37l15 12 10-17 10 17 15-12-4 26z" fill="${fill}" stroke="${edge}" stroke-width="2.4" stroke-linejoin="round"/>
        <rect x="29" y="63" width="42" height="7" rx="2" fill="${fill}" stroke="${edge}" stroke-width="2.4"/>
        <circle cx="25" cy="36" r="3.4" fill="${fill}" stroke="${edge}" stroke-width="1.6"/><circle cx="50" cy="31" r="3.4" fill="${fill}" stroke="${edge}" stroke-width="1.6"/><circle cx="75" cy="36" r="3.4" fill="${fill}" stroke="${edge}" stroke-width="1.6"/>`;

const PIECES = {
    1: disc('red', '#5c0f08', 'red'),
    2: disc('white', '#8a7f68', 'white'),
    3: `${disc('red', '#5c0f08', 'red')}${crown('#f3d680', '#6b4d10')}`,
    4: `${disc('white', '#8a7f68', 'white')}${crown('#d9a93a', '#5e430c')}`
};

const DEFS = `
    <radialGradient id="g-red" cx=".36" cy=".3" r=".85"><stop offset="0" stop-color="#f08468"/><stop offset=".5" stop-color="#cc3b25"/><stop offset="1" stop-color="#7d160c"/></radialGradient>
    <radialGradient id="g-white" cx=".36" cy=".3" r=".85"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#efe7d3"/><stop offset="1" stop-color="#b7ab90"/></radialGradient>
    <radialGradient id="g-hi-red"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <radialGradient id="g-hi-white"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pieces = Object.entries(PIECES).map(([key, body]) => `<symbol id="p-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pieces}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 駒1つ（piece：1 赤・2 白・3 赤のキング・4 白のキング）
export const pieceSvg = (piece, cls = '') => `<svg class="stone ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#p-${piece}"/></svg>`;

export const COLOR_NAME = { 1: '赤', 2: '白' };
export const PIECE_NAME = { 1: '赤の駒', 2: '白の駒', 3: '赤のキング', 4: '白のキング' };
