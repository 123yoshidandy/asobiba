/**
 * 絵（すべて自作の SVG）
 * 駒は2種類。色だけで区別しないよう、形も違う：
 *   トラ＝橙の丸に、黒い縞・とがった耳・白い頬・黒い鼻／ヤギ＝白い丸に、巻いた角・あごひげ・長い耳
 * 駒の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

// 駒（viewBox 0 0 100 100。中心 50,50）
const PIECES = {
    tiger: `<circle cx="50" cy="55" r="42" fill="#000" fill-opacity=".25"/>
        <path d="M14 46L18 8l30 20z" fill="#e0771c" stroke="#3a1704" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M86 46L82 8L52 28z" fill="#e0771c" stroke="#3a1704" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M23 34l1-14 11 8zM77 34l-1-14-11 8z" fill="#fff4e0"/>
        <circle cx="50" cy="54" r="40" fill="url(#g-tiger)" stroke="#3a1704" stroke-width="4"/>
        <path d="M50 16v16M38 18l4 14M62 18l-4 14M12 48l14 4M12 62l14-2M88 48L74 52M88 62l-14-2" fill="none" stroke="#2a1204" stroke-width="5" stroke-linecap="round"/>
        <path d="M22 66c8-6 20 2 28 14c8-12 20-20 28-14c-2 18-14 28-28 28S24 84 22 66z" fill="#fff4e0" stroke="#3a1704" stroke-width="3" stroke-linejoin="round"/>
        <ellipse cx="36" cy="48" rx="5" ry="6" fill="#ffe14a" stroke="#2a1204" stroke-width="2"/><ellipse cx="64" cy="48" rx="5" ry="6" fill="#ffe14a" stroke="#2a1204" stroke-width="2"/>
        <ellipse cx="36" cy="48" rx="1.8" ry="4.5" fill="#2a1204"/><ellipse cx="64" cy="48" rx="1.8" ry="4.5" fill="#2a1204"/>
        <path d="M44 66h12l-6 8z" fill="#2a1204" stroke="#2a1204" stroke-width="3" stroke-linejoin="round"/>`,
    goat: `<ellipse cx="50" cy="58" rx="36" ry="40" fill="#000" fill-opacity=".25"/>
        <path d="M20 44C6 38 3 50 10 57c6 4 14 0 20-4z" fill="#e8ecf0" stroke="#6c7886" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M80 44c14-6 17 6 10 13c-6 4-14 0-20-4z" fill="#e8ecf0" stroke="#6c7886" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M37 32C25 25 22 10 33 3M63 32c12-7 15-22 4-29" fill="none" stroke="#4e3a1e" stroke-width="10" stroke-linecap="round"/>
        <path d="M37 32C25 25 22 10 33 3M63 32c12-7 15-22 4-29" fill="none" stroke="#c4a468" stroke-width="5.5" stroke-linecap="round"/>
        <path d="M29 19l7 2M27 12l7 3M71 19l-7 2M73 12l-7 3" stroke="#4e3a1e" stroke-width="2" stroke-linecap="round"/>
        <path d="M50 14C74 14 84 36 82 58C80 78 68 90 50 90S20 78 18 58C16 36 26 14 50 14z" fill="url(#g-goat)" stroke="#6c7886" stroke-width="4"/>
        <path d="M50 20c-5 6-5 12 0 16c5-4 5-10 0-16z" fill="#dfe5ea" stroke="#6c7886" stroke-width="1.5"/>
        <path d="M34 66c0-9 7-12 16-12s16 3 16 12c0 9-6 18-16 18S34 75 34 66z" fill="#fff" stroke="#6c7886" stroke-width="3"/>
        <path d="M44 66c0 3 2 4 3 3M56 66c0 3-2 4-3 3" fill="none" stroke="#6c7886" stroke-width="2.5" stroke-linecap="round"/>
        <path d="M46 76q4 3 8 0" fill="none" stroke="#6c7886" stroke-width="2.5" stroke-linecap="round"/>
        <path d="M43 86c-2 6 0 11 7 13c7-2 9-7 7-13z" fill="#f3f5f7" stroke="#6c7886" stroke-width="3" stroke-linejoin="round"/>
        <ellipse cx="34" cy="46" rx="6.5" ry="5" fill="#ffe9a0" stroke="#4a3a1a" stroke-width="2"/><ellipse cx="66" cy="46" rx="6.5" ry="5" fill="#ffe9a0" stroke="#4a3a1a" stroke-width="2"/>
        <rect x="30" y="44.500" width="8" height="3.200" rx="1.600" fill="#1a1a1a"/><rect x="62" y="44.500" width="8" height="3.200" rx="1.600" fill="#1a1a1a"/>`
};

const DEFS = `
    <radialGradient id="g-tiger" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#ffa64d"/><stop offset=".6" stop-color="#e2751d"/><stop offset="1" stop-color="#a8480c"/></radialGradient>
    <radialGradient id="g-goat" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#f1f3f6"/><stop offset="1" stop-color="#c4cdd6"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pieces = Object.entries(PIECES).map(([key, body]) => `<symbol id="d-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pieces}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 駒の symbol の名前（盤の駒の番号：1 ヤギ・2 トラ）
export const PIECE_SYMBOL = { 1: 'goat', 2: 'tiger' };

// 駒1つ
export const pieceSvg = (piece, cls = '') => `<svg class="piece-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-${PIECE_SYMBOL[piece]}"/></svg>`;

export const SIDE_NAME = { 1: 'ヤギ', 2: 'トラ' };
// 陣営の駒の絵（陣営の番号は駒の番号と同じ：1 ヤギ・2 トラ）
export const sidePieceSvg = (side, cls = '') => pieceSvg(side, cls);
