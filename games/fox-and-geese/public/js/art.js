/**
 * 絵（すべて自作の SVG）
 * 駒は2種類。色だけで区別しないよう、形も違う：
 *   きつね＝橙の丸に、とがった耳・白い頬・黒い鼻／がちょう＝白い丸に、橙のくちばしと、羽の線
 * 駒の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

// 駒（viewBox 0 0 100 100。中心 50,50）
const PIECES = {
    fox: `<circle cx="50" cy="55" r="42" fill="#000" fill-opacity=".25"/>
        <path d="M14 46L18 8l30 20z" fill="#d9601a" stroke="#4a1c05" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M86 46L82 8L52 28z" fill="#d9601a" stroke="#4a1c05" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M22 36l1-16 12 9zM78 36l-1-16-12 9z" fill="#3a1204"/>
        <circle cx="50" cy="54" r="40" fill="url(#g-fox)" stroke="#4a1c05" stroke-width="4"/>
        <path d="M10 60c10-6 22 4 40 20c18-16 30-26 40-20c-4 22-20 34-40 34S14 82 10 60z" fill="#fff4e0" stroke="#4a1c05" stroke-width="3" stroke-linejoin="round"/>
        <ellipse cx="35" cy="48" rx="5" ry="6" fill="#2a1204"/><ellipse cx="65" cy="48" rx="5" ry="6" fill="#2a1204"/>
        <circle cx="36.5" cy="46" r="1.8" fill="#fff"/><circle cx="66.5" cy="46" r="1.8" fill="#fff"/>
        <path d="M43 68h14l-7 9z" fill="#2a1204" stroke="#2a1204" stroke-width="3" stroke-linejoin="round"/>`,
    goose: `<circle cx="50" cy="52" r="44" fill="#000" fill-opacity=".25"/>
        <circle cx="50" cy="50" r="44" fill="url(#g-goose)" stroke="#7a8794" stroke-width="4"/>
        <path d="M34 82c-6-10-6-24 2-34c6-8 14-8 20-4" fill="none" stroke="#b6c0cb" stroke-width="5" stroke-linecap="round"/>
        <path d="M66 82c6-10 6-24-2-34" fill="none" stroke="#b6c0cb" stroke-width="5" stroke-linecap="round"/>
        <circle cx="50" cy="34" r="15" fill="#fff" stroke="#7a8794" stroke-width="3.5"/>
        <path d="M41 26l9-18l9 18z" fill="#f08a1a" stroke="#7a3c05" stroke-width="3" stroke-linejoin="round"/>
        <circle cx="44" cy="35" r="2.8" fill="#1a1a1a"/><circle cx="56" cy="35" r="2.8" fill="#1a1a1a"/>
        <ellipse cx="36" cy="18" rx="12" ry="5" fill="#fff" fill-opacity=".7" transform="rotate(-28 36 18)"/>`
};

const DEFS = `
    <radialGradient id="g-fox" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#ff9a4d"/><stop offset=".6" stop-color="#e2681d"/><stop offset="1" stop-color="#a8420c"/></radialGradient>
    <radialGradient id="g-goose" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#f1f5f9"/><stop offset="1" stop-color="#c9d3dd"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pieces = Object.entries(PIECES).map(([key, body]) => `<symbol id="d-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pieces}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 駒の symbol の名前（盤の駒の番号：1 がちょう・2 きつね）
export const PIECE_SYMBOL = { 1: 'goose', 2: 'fox' };

// 駒1つ
export const pieceSvg = (piece, cls = '') => `<svg class="piece-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-${PIECE_SYMBOL[piece]}"/></svg>`;

export const SIDE_NAME = { 1: 'きつね', 2: 'がちょう' };
// 陣営の駒の絵（きつね → きつね、がちょう → がちょう）
export const sidePieceSvg = (side, cls = '') => pieceSvg(side === 1 ? 2 : 1, cls);
