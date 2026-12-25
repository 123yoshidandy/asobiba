/**
 * 絵（すべて自作の SVG）
 * 駒は八角の木の駒。楚は緑、漢は朱の字で、漢の駒だけ内側の枠が二重でない点線になる（色だけに頼らない）。王は大きく、士と卒・兵は小さい
 * 駒の絵は symbol として一度だけページに入れ、use で使い回す（id は d-<駒の番号>。番号は rules.js の piece()）
 */

import { PIECE_CHARS, piece } from './rules.js';

const ICONS = {
    flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
    draw: '<circle cx="12" cy="12" r="9"/><path d="M8 10h8M8 14h8"/>',
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

const INK = { 0: '#12603c', 1: '#b3211b' };
// 駒の大きさ（種類ごと。盤の1マスを100としたときの、八角形の差し渡し）
export const PIECE_SIZE = [0, 100, 76, 90, 90, 90, 90, 76];

const octagon = (r) => {
    const a = r * 0.4142;
    return [[-a, -r], [a, -r], [r, -a], [r, a], [a, r], [-a, r], [-r, a], [-r, -a]].map(([x, y]) => `${(50 + x).toFixed(1)},${(50 + y).toFixed(1)}`).join(' ');
};

const pieceBody = (side, char) => `<polygon points="${octagon(47)}" transform="translate(0 3)" fill="#000" fill-opacity=".28"/>
    <polygon points="${octagon(47)}" fill="#8a5a22"/>
    <polygon points="${octagon(43.5)}" fill="url(#g-wood)"/>
    <polygon points="${octagon(35)}" fill="none" stroke="${INK[side]}" stroke-width="3"${side ? ' stroke-dasharray="11 5"' : ''}/>
    <text x="50" y="52" text-anchor="middle" dominant-baseline="central" font-family="'Noto Serif JP','Hiragino Mincho ProN','Yu Mincho','Songti SC','SimSun',serif" font-weight="900" font-size="46" fill="${INK[side]}">${char}</text>`;

const DEFS = `<radialGradient id="g-wood" cx=".38" cy=".3" r=".95"><stop offset="0" stop-color="#fff0c8"/><stop offset=".6" stop-color="#f0cf8a"/><stop offset="1" stop-color="#d4a553"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pieces = [0, 1].flatMap(side => PIECE_CHARS[side].map((char, type) => (type ? `<symbol id="d-${piece(type, side)}" viewBox="0 0 100 100">${pieceBody(side, char)}</symbol>` : ''))).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pieces}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 駒1つ（p：駒の番号）
export const pieceSvg = (p, cls = '') => `<svg class="piece-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-${p}"/></svg>`;

export const SIDE_LABEL = { 0: '楚', 1: '漢' };
