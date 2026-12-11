/**
 * 絵（すべて自作の SVG）
 * 駒は2種類の石。色だけで区別しないよう、形も違う：
 *   白＝明るい石に、細い輪／黒＝暗い石に、中央の濃い丸
 * 駒の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

// 駒（viewBox 0 0 100 100。中心 50,50）
const PIECES = {
    white: `<circle cx="50" cy="54" r="44" fill="#000" fill-opacity=".28"/>
        <circle cx="50" cy="50" r="44" fill="url(#g-white)" stroke="#8a7f6a" stroke-width="4"/>
        <circle cx="50" cy="50" r="27" fill="none" stroke="#b8ad96" stroke-width="5"/>
        <ellipse cx="36" cy="30" rx="13" ry="6" fill="#fff" fill-opacity=".8" transform="rotate(-30 36 30)"/>`,
    black: `<circle cx="50" cy="54" r="44" fill="#000" fill-opacity=".28"/>
        <circle cx="50" cy="50" r="44" fill="url(#g-black)" stroke="#000" stroke-width="4"/>
        <circle cx="50" cy="50" r="15" fill="#05070a" stroke="#6c7686" stroke-width="3"/>
        <ellipse cx="36" cy="30" rx="13" ry="6" fill="#fff" fill-opacity=".28" transform="rotate(-30 36 30)"/>`
};

const DEFS = `
    <radialGradient id="g-white" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#f3ecdc"/><stop offset="1" stop-color="#cfc4aa"/></radialGradient>
    <radialGradient id="g-black" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#5a6270"/><stop offset=".55" stop-color="#2b313b"/><stop offset="1" stop-color="#0d1015"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pieces = Object.entries(PIECES).map(([key, body]) => `<symbol id="d-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pieces}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 駒の symbol の名前（盤の駒の番号：1 白・2 黒）
export const PIECE_SYMBOL = { 1: 'white', 2: 'black' };

// 駒1つ
export const pieceSvg = (piece, cls = '') => `<svg class="piece-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-${PIECE_SYMBOL[piece]}"/></svg>`;

export const SIDE_NAME = { 1: '白', 2: '黒' };
// 陣営の駒の絵（陣営の番号は駒の番号と同じ）
export const sidePieceSvg = (side, cls = '') => pieceSvg(side, cls);
