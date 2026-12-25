/**
 * 動物の顔（SVG の文字列）。画面と遊び方の図で同じものを使う
 */

import { ANIMALS } from './game.js';

const c = (cx, cy, r, fill) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
const e = (cx, cy, rx, ry, fill, turn = 0) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}"${turn ? ` transform="rotate(${turn} ${cx} ${cy})"` : ''}/>`;
const p = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
const line = (d, color, w = 3) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const eyes = (y = 30, dx = 9) => c(32 - dx, y, 3, '#2d1c10') + c(32 + dx, y, 3, '#2d1c10');

const FACES = {
    chick: () => c(32, 36, 22, '#ffd93d') + line('M32 14 q-3 -9 4 -9', '#f2b300') + eyes(31) + p('M25 40 L39 40 L32 49 Z', '#f08a1c'),
    rabbit: () => e(23, 14, 6, 15, '#fff', -8) + e(41, 14, 6, 15, '#fff', 8) + e(23, 14, 2.5, 10, '#f7a8b8', -8) + e(41, 14, 2.5, 10, '#f7a8b8', 8) + c(32, 39, 20, '#fff') + eyes(36) + c(32, 44, 3, '#e8728a') + line('M32 47 v4', '#8a6a5a', 2),
    cat: () => p('M10 30 L13 6 L30 18 Z', '#8d8f99') + p('M54 30 L51 6 L34 18 Z', '#8d8f99') + c(32, 36, 22, '#8d8f99') + eyes(33) + p('M28 41 L36 41 L32 45 Z', '#f39ab0') + line('M8 40 l12 2 M8 48 l12 -2 M56 40 l-12 2 M56 48 l-12 -2', '#f4f4f6', 1.8),
    sheep: () => [[18, 18], [32, 13], [46, 18], [52, 31], [12, 31], [15, 45], [49, 45], [32, 50]].map(([x, y]) => c(x, y, 11, '#f6f1e6')).join('') + e(11, 33, 8, 4, '#5b4636', 25) + e(53, 33, 8, 4, '#5b4636', -25) + e(32, 36, 15, 18, '#6d5544') + c(26, 32, 3, '#fff') + c(38, 32, 3, '#fff') + line('M28 45 q4 3 8 0', '#f6f1e6', 2),
    fox: () => p('M9 28 L12 4 L30 18 Z', '#e8751f') + p('M55 28 L52 4 L34 18 Z', '#e8751f') + p('M7 28 Q32 6 57 28 L32 58 Z', '#e8751f') + p('M7 28 Q22 34 26 44 L32 58 Z', '#fff5e6') + p('M57 28 Q42 34 38 44 L32 58 Z', '#fff5e6') + eyes(29, 10) + c(32, 54, 4, '#2d1c10'),
    deer: () => line('M22 18 L14 4 M17 10 L7 10 M42 18 L50 4 M47 10 L57 10', '#8a5a2b', 3.5) + e(12, 27, 9, 5, '#b9773c', 25) + e(52, 27, 9, 5, '#b9773c', -25) + e(32, 36, 17, 22, '#b9773c') + e(32, 48, 10, 9, '#f3dcb8') + eyes(31) + e(32, 45, 5, 3.5, '#2d1c10'),
    bear: () => c(15, 17, 10, '#7a4a28') + c(49, 17, 10, '#7a4a28') + c(15, 17, 5, '#c28a5c') + c(49, 17, 5, '#c28a5c') + c(32, 36, 23, '#7a4a28') + e(32, 45, 12, 10, '#d9aa7c') + eyes(31, 10) + e(32, 41, 5, 3.5, '#2d1c10') + line('M32 44 v5', '#2d1c10', 2),
    elephant: () => e(12, 30, 11, 18, '#8fa3bd') + e(52, 30, 11, 18, '#8fa3bd') + c(32, 29, 19, '#a9bcd4') + line('M32 36 q-2 20 10 20', '#a9bcd4', 10) + eyes(27) + line('M23 43 q1 8 7 9', '#fff8e8', 4)
};

export const animalSvg = (kind, cls = 'face') => `<svg class="${cls}" viewBox="0 0 64 64" role="img" aria-label="${ANIMALS[kind].name}">${FACES[ANIMALS[kind].id]()}</svg>`;
