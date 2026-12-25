/**
 * 絵（自作の SVG）：駒・振り駒（金将4枚）・タイトルの絵
 * 駒の形は、将棋の五角形。中心が (0, 0)、縦がおよそ -46〜44
 */

import { FACES } from './course.js';

export const SEAT_COLORS = ['#c8372d', '#2563c4', '#1f8a55', '#8a4bb8'];

const KOMA = 'M0,-46 L31,-32 L40,44 L-40,44 L-31,-32 Z';

const text = (chars, size) => (chars.length === 1
    ? `<text y="${size * 0.42}" text-anchor="middle" font-size="${size}">${chars}</text>`
    : `<text text-anchor="middle" font-size="${size}"><tspan x="0" y="${-size * 0.1}">${chars[0]}</tspan><tspan x="0" y="${size * 0.92}">${chars[1]}</tspan></text>`);

export const komaShape = (cls = 'koma-body') => `<path class="${cls}" d="${KOMA}"/>`;

// 盤の上の駒（色は席、字は位）
export function komaSvg(label, color, { asleep = false } = {}) {
    return `<svg class="koma${asleep ? ' asleep' : ''}" viewBox="-50 -52 100 102" aria-hidden="true">
        <g${asleep ? ' transform="rotate(180)"' : ''}><path d="${KOMA}" fill="#f6dfa4" stroke="${color}" stroke-width="10" stroke-linejoin="round"/>
        <g class="koma-text" fill="${color}">${text(label, 50)}</g></g></svg>`;
}

// 振り駒の1枚を、(0,0) を中心に描く。face は FACES の id
export function goldPiece(face) {
    const ring = face === 'stand' || face === 'upside' || face === 'side';
    const mark = ring ? '<circle class="gold-ring" r="56"/>' : '';
    const shape = `<path class="gold-wood ${face === 'back' ? 'plain' : ''}" d="${KOMA}"/>`;
    const letters = face === 'back' ? '' : `<g class="gold-text">${text('金将', 30)}</g>`;
    const angle = face === 'upside' ? 180 : face === 'side' ? 90 : 0;
    const stand = face === 'stand' ? '<ellipse class="gold-base" cy="47" rx="46" ry="9"/>' : '';
    const edge = face === 'side' ? '<path class="gold-edge" d="M-40,44 L40,44 L40,54 L-40,54 Z"/>' : '';
    return `${mark}${stand}<g transform="rotate(${angle})">${shape}${letters}${edge}</g>`;
}

export const goldSvg = (face) => `<svg class="gold" viewBox="-60 -62 120 122" aria-hidden="true">${goldPiece(face)}</svg>`;

export const faceCaption = (face) => `${FACES[face].label} ${FACES[face].points}`;

export function titleArt() {
    const koma = (x, y, r, inner) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(.55)">${inner}</g>`;
    const board = Array.from({ length: 5 }, (_, i) => `<path d="M${20 + i * 35} 6v64M20 ${6 + i * 16}h140"/>`).join('');
    return `<svg class="title-svg" viewBox="0 0 180 76">
        <rect x="14" y="1" width="152" height="74" rx="6" fill="#d9a95f"/>
        <g stroke="#6b4a1e" stroke-width="1" fill="none">${board}</g>
        ${koma(48, 38, -14, goldPiece('face'))}${koma(90, 40, 8, goldPiece('back'))}${koma(132, 36, 0, goldPiece('upside'))}
    </svg>`;
}
