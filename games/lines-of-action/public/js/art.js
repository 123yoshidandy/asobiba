/**
 * 絵（すべて自作の SVG）
 * 駒は丸い石。先手は黒（白い縁と、中に小さな白い点）、後手は白（黒い縁）。色だけで区別しないよう、黒には中心の点を付ける
 * 駒の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

const PIECES = {
    p1: `<circle cx="50" cy="53" r="42" fill="#000" fill-opacity=".28"/>
    <circle cx="50" cy="50" r="42" fill="url(#g-black)" stroke="#e8dcc4" stroke-width="4"/>
    <circle cx="50" cy="50" r="10" fill="#e8dcc4" fill-opacity=".85"/>`,
    p2: `<circle cx="50" cy="53" r="42" fill="#000" fill-opacity=".28"/>
    <circle cx="50" cy="50" r="42" fill="url(#g-white)" stroke="#3a3026" stroke-width="4"/>`
};

const DEFS = `
    <radialGradient id="g-black" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#5a5048"/><stop offset=".5" stop-color="#26201a"/><stop offset="1" stop-color="#0c0a08"/></radialGradient>
    <radialGradient id="g-white" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#efe6d6"/><stop offset="1" stop-color="#cbbfa8"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pieces = Object.entries(PIECES).map(([key, body]) => `<symbol id="d-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pieces}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 駒1つ（陣営 1 先手・2 後手）
export const pieceSvg = (side, cls = '') => `<svg class="piece-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-p${side}"/></svg>`;

export const SIDE_NAME = { 1: '先手（黒）', 2: '後手（白）' };
