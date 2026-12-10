/**
 * 絵（すべて自作の SVG）
 * 駒は3種類。色だけで区別しないよう、形の印も付ける：
 *   攻め手＝暗い赤の駒に、下向きの槍先（三角）／守り手＝象牙色の駒に、輪／王＝金の駒に、王冠
 * 駒の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

// 駒（viewBox 0 0 100 100。中心 50,50、半径 44）
const PIECES = {
    atk: `<circle cx="50" cy="52" r="44" fill="#000" fill-opacity=".25"/>
        <circle cx="50" cy="50" r="44" fill="url(#g-atk)"/>
        <circle cx="50" cy="50" r="44" fill="none" stroke="#2a0b0b" stroke-width="4"/>
        <circle cx="50" cy="50" r="35" fill="none" stroke="#ffb3a0" stroke-opacity=".4" stroke-width="2.5"/>
        <path d="M30 34h40L50 72z" fill="#ffe3d6" stroke="#4a1410" stroke-width="3" stroke-linejoin="round"/>
        <ellipse cx="36" cy="22" rx="13" ry="6" fill="#fff" fill-opacity=".3" transform="rotate(-28 36 22)"/>`,
    def: `<circle cx="50" cy="52" r="44" fill="#000" fill-opacity=".25"/>
        <circle cx="50" cy="50" r="44" fill="url(#g-def)"/>
        <circle cx="50" cy="50" r="44" fill="none" stroke="#6b5a30" stroke-width="4"/>
        <circle cx="50" cy="50" r="24" fill="none" stroke="#7a6a3c" stroke-width="8"/>
        <circle cx="50" cy="50" r="31" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2"/>
        <ellipse cx="36" cy="22" rx="13" ry="6" fill="#fff" fill-opacity=".55" transform="rotate(-28 36 22)"/>`,
    king: `<circle cx="50" cy="52" r="44" fill="#000" fill-opacity=".25"/>
        <circle cx="50" cy="50" r="44" fill="url(#g-king)"/>
        <circle cx="50" cy="50" r="44" fill="none" stroke="#6e4a00" stroke-width="4"/>
        <circle cx="50" cy="50" r="36" fill="none" stroke="#fff3b8" stroke-opacity=".6" stroke-width="2.5"/>
        <path d="M27 66V38l14 15 9-20 9 20 14-15v28z" fill="#7a2a12" stroke="#3b1204" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M27 70h46" stroke="#3b1204" stroke-width="5" stroke-linecap="round"/>
        <circle cx="50" cy="31" r="4" fill="#7a2a12" stroke="#3b1204" stroke-width="2.5"/>
        <ellipse cx="36" cy="22" rx="13" ry="6" fill="#fff" fill-opacity=".5" transform="rotate(-28 36 22)"/>`,
    // 盤の目印：角の旗と玉座の十字
    corner: `<circle cx="50" cy="50" r="34" fill="#6e4a00" fill-opacity=".25"/>
        <path d="M50 12l9 22 24 2-18 16 6 24-21-13-21 13 6-24-18-16 24-2z" fill="#f5c542" stroke="#7a5200" stroke-width="3" stroke-linejoin="round"/>`,
    throne: `<rect x="14" y="14" width="72" height="72" rx="10" fill="none" stroke="#7a5200" stroke-width="4" stroke-dasharray="9 7"/>
        <path d="M50 24v52M24 50h52" stroke="#7a5200" stroke-width="6" stroke-linecap="round" stroke-opacity=".75"/>
        <circle cx="50" cy="50" r="7" fill="#f5c542" stroke="#7a5200" stroke-width="3"/>`
};

const DEFS = `
    <radialGradient id="g-atk" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#e46a56"/><stop offset=".55" stop-color="#a5271f"/><stop offset="1" stop-color="#5e1210"/></radialGradient>
    <radialGradient id="g-def" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#fffaf0"/><stop offset=".55" stop-color="#f0e2bd"/><stop offset="1" stop-color="#c7b27a"/></radialGradient>
    <radialGradient id="g-king" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#fff0a3"/><stop offset=".55" stop-color="#f2b705"/><stop offset="1" stop-color="#b57b00"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pieces = Object.entries(PIECES).map(([key, body]) => `<symbol id="d-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pieces}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 駒の symbol の名前（盤の駒の番号：1 攻め手・2 守り手・3 王）
export const PIECE_SYMBOL = { 1: 'atk', 2: 'def', 3: 'king' };

// 駒1つ
export const pieceSvg = (piece, cls = '') => `<svg class="piece-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-${PIECE_SYMBOL[piece]}"/></svg>`;

export const SIDE_NAME = { 1: '攻め手', 2: '守り手' };
// 陣営の駒の絵（攻め手 → 攻め手の駒、守り手 → 王）
export const sidePieceSvg = (side, cls = '') => pieceSvg(side === 1 ? 1 : 3, cls);
