/**
 * 絵（すべて自作の SVG）
 * 駒は、色（白木・紺）・高さ（背丈が倍ほど違う）・形（丸い筒・角ばった柱）・穴（上の面の大きなくぼみと金の縁）を、
 * 小さく描いても見分けられるように描く。どの駒も足もとの高さをそろえる（高さの違いが一目で分かる）
 */

import { CELLS, traitOf, pieceName } from './rules.js';

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">${lines}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 面の色：[上の面, 横の面, 影の面, 縁]
const TONES = [
    ['#fff4d6', '#ecd7a4', '#cdb277', '#5f4318'],
    ['#6679c4', '#37478a', '#222e63', '#0c1233']
];

export function pieceSvg(piece, cls = '') {
    const [top, side, shade, edge] = TONES[traitOf(piece, 0)];
    const y = traitOf(piece, 1) ? 26 : 60;       // 上の面の中心の高さ
    const square = traitOf(piece, 2);
    const hole = traitOf(piece, 3);
    const body = square
        ? `<path d="M17 ${y}H50V98H17Z" fill="${side}"/><path d="M50 ${y}H83V98H50Z" fill="${shade}"/>
           <path d="M17 ${y}V98H83V${y}" fill="none" stroke="${edge}" stroke-width="3"/>
           <path d="M17 ${y - 15}H83V${y + 15}H17Z" fill="${top}" stroke="${edge}" stroke-width="3"/>`
        : `<path d="M17 ${y}V85A33 13 0 0 0 83 85V${y}Z" fill="${side}" stroke="${edge}" stroke-width="3"/>
           <path d="M64 ${y + 13}V96A33 13 0 0 0 83 85V${y}A33 17 0 0 1 64 ${y + 13}Z" fill="${shade}"/>
           <ellipse cx="50" cy="${y}" rx="33" ry="17" fill="${top}" stroke="${edge}" stroke-width="3"/>`;
    const dent = hole ? `<ellipse cx="50" cy="${y}" rx="17" ry="9.5" fill="#160d05" stroke="#f2b434" stroke-width="4"/>` : '';
    return `<svg class="piece-art ${cls}" viewBox="0 0 100 102" aria-hidden="true">${body}${dent}</svg>`;
}

export const pieceLabel = pieceName;

/**
 * 小さな盤（タイトルの絵と遊び方の図）
 *   pieces：{ マス: 駒 }、marks：{ マス: 印 }（win そろった・target 置ける）
 */
export function miniBoard({ pieces = {}, marks = {}, cls = '' } = {}) {
    const cells = Array.from({ length: CELLS }, (_, c) => {
        const mark = marks[c] ? ` m-${marks[c]}` : '';
        return `<span class="mc${mark}">${pieces[c] === undefined ? '' : pieceSvg(pieces[c])}</span>`;
    }).join('');
    return `<span class="mini ${cls}" aria-hidden="true">${cells}</span>`;
}
