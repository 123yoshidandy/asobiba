/**
 * 絵（すべて自作の SVG）
 * 駒は丸い木の駒で、赤は朱の、黒は墨の字（赤：帥仕相馬車炮兵／黒：将士象馬車砲卒）。色だけでなく字でも区別できる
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

const INK = { 0: '#b3211b', 1: '#1d1a17' };
const RING = { 0: '#a8231d', 1: '#2a2622' };

// 伏せ駒の裏：側の色の円盤に、置かれた場所の駒の字（動き方の目印）。色のほかに、内側の輪が赤は実線・黒は点線
const BACK = { 0: '#8e2620', 1: '#2e2a27' };
const backBody = (side, char) => `<circle cx="50" cy="53" r="45" fill="#000" fill-opacity=".28"/>
    <circle cx="50" cy="50" r="45" fill="#8a5a22"/>
    <circle cx="50" cy="50" r="42.5" fill="${BACK[side]}"/>
    <circle cx="50" cy="50" r="33" fill="none" stroke="#f3d99b" stroke-width="3.5"${side ? ' stroke-dasharray="9 7"' : ''}/>
    <text x="50" y="52" text-anchor="middle" dominant-baseline="central" font-family="'Noto Serif JP','Hiragino Mincho ProN','Yu Mincho','Songti SC','SimSun',serif" font-weight="900" font-size="34" fill="#f3d99b">${char}</text>`;

// 駒（viewBox 0 0 100 100。中心 50,50、半径 45）：影・木の円盤・縁・内側の細い輪・字
const pieceBody = (side, char) => `<circle cx="50" cy="53" r="45" fill="#000" fill-opacity=".28"/>
    <circle cx="50" cy="50" r="45" fill="#8a5a22"/>
    <circle cx="50" cy="50" r="42.5" fill="url(#g-wood)"/>
    <circle cx="50" cy="50" r="34.5" fill="none" stroke="${RING[side]}" stroke-width="3"/>
    <circle cx="50" cy="50" r="30" fill="none" stroke="${RING[side]}" stroke-opacity=".45" stroke-width="1.2"/>
    <ellipse cx="36" cy="22" rx="15" ry="6" fill="#fff" fill-opacity=".34" transform="rotate(-28 36 22)"/>
    <text x="50" y="52" text-anchor="middle" dominant-baseline="central" font-family="'Noto Serif JP','Hiragino Mincho ProN','Yu Mincho','Songti SC','SimSun',serif" font-weight="900" font-size="45" fill="${INK[side]}">${char}</text>`;

const DEFS = `<radialGradient id="g-wood" cx=".38" cy=".3" r=".95"><stop offset="0" stop-color="#fff0c8"/><stop offset=".6" stop-color="#f0cf8a"/><stop offset="1" stop-color="#d4a553"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pieces = [0, 1].flatMap(side => PIECE_CHARS[side].map((char, type) => (type ? `<symbol id="d-${piece(type, side)}" viewBox="0 0 100 100">${pieceBody(side, char)}</symbol>` : ''))).join('');
    const backs = [0, 1].flatMap(side => PIECE_CHARS[side].map((char, type) => (type ? `<symbol id="d-b${piece(type, side)}" viewBox="0 0 100 100">${backBody(side, char)}</symbol>` : ''))).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pieces}${backs}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 駒1つ（p：駒の番号）
export const pieceSvg = (p, cls = '') => `<svg class="piece-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-${p}"/></svg>`;

export const SIDE_LABEL = { 0: '赤', 1: '黒' };
