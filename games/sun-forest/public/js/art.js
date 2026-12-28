/** 絵（すべて自作の SVG）。木は、席の色と形（○△□◇）で見分ける */
import { CELLS, leafOf, shadowDir, shaded } from './board.js';

export const SEAT_COLORS = ['#e8862f', '#3f8fd8', '#a85fc4', '#e2545c'];
export const SEAT_MARKS = ['●', '▲', '■', '◆'];
const S = 10;
const W = Math.sqrt(3) * S;
export const centerOf = (i) => [W * (CELLS[i][0] + CELLS[i][1] / 2), 1.5 * S * CELLS[i][1]];
const LEAF_FILL = ['#d9e8b0', '#bcd98a', '#97c269', '#74a94f'];

const hex = ([x, y], r) => Array.from({ length: 6 }, (_, k) => {
    const a = Math.PI / 180 * (60 * k - 30);
    return `${(x + r * Math.cos(a)).toFixed(2)},${(y + r * Math.sin(a)).toFixed(2)}`;
}).join(' ');

export function treeShape(seat, size, [x, y], dark = false) {
    const color = SEAT_COLORS[seat];
    const r = [2.2, 4.2, 5.6, 7.2][size];
    const body = size === 0
        ? `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.8}" fill="${color}" stroke="#33220f" stroke-width=".6"/>`
        : `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="#33220f" stroke-width=".7"/><text x="${x}" y="${y + r * 0.38}" font-size="${r * 1.15}" font-weight="800" text-anchor="middle" fill="#fff">${size}</text>`;
    const mark = `<text x="${x + 5.6}" y="${y - 3.6}" font-size="4.6" text-anchor="middle" fill="${color}" stroke="#fff" stroke-width="1" paint-order="stroke">${SEAT_MARKS[seat]}</text>`;
    return `<g opacity="${dark ? 0.55 : 1}">${body}${mark}</g>`;
}

/** 盤の SVG。opts: { targets: 押せるマス, selected, hint: [マス] } */
export function boardSvg(trees, sun, { targets = [], selected = -1, hint = [], width = null, preview = null } = {}) {
    const dark = shaded(trees, sun);
    const can = new Set(targets);
    const lit = new Set(hint);
    const cells = CELLS.map((_, i) => {
        const p = centerOf(i);
        const stroke = lit.has(i) ? '#ffea00' : i === selected ? '#c22' : can.has(i) ? '#fff' : '#5b7a3a';
        const w = lit.has(i) || i === selected || can.has(i) ? 1.4 : 0.5;
        return `<polygon class="cell${lit.has(i) ? ' recommended' : ''}" data-cell="${i}" points="${hex(p, S - 0.4)}" fill="${LEAF_FILL[leafOf(i) - 1]}" stroke="${stroke}" stroke-width="${w}"/>`
            + `<text x="${p[0]}" y="${p[1] + 8}" font-size="3.6" text-anchor="middle" fill="#3d5522" pointer-events="none">${'・'.repeat(leafOf(i))}</text>`
            + (dark.has(i) ? `<polygon points="${hex(p, S - 0.6)}" fill="#1a2440" opacity=".28" pointer-events="none"/>` : '');
    }).join('');
    const things = trees.map((t, i) => (t ? `<g pointer-events="none">${treeShape(t.seat, t.size, centerOf(i), dark.has(i))}</g>` : '')).join('');
    // 下見：最初に置く小さい木を薄く出す
    const ghost = preview ? `<g class="ghost" pointer-events="none" opacity=".5">${treeShape(preview.seat, 1, centerOf(preview.cell))}</g>` : '';
    // 日は、影の伸びる向きの反対側
    const [dq, dr] = shadowDir(sun);
    const dx = W * (dq + dr / 2);
    const dy = 1.5 * S * dr;
    const len = Math.hypot(dx, dy);
    const sx = -dx / len * 69;
    const sy = -dy / len * 69;
    const sunMark = `<g pointer-events="none"><circle cx="${sx}" cy="${sy}" r="7" fill="#ffd23f" stroke="#e08a00" stroke-width="1.4"/><path d="M${sx * 0.86} ${sy * 0.86}L${sx * 0.76} ${sy * 0.76}" stroke="#ffd23f" stroke-width="2.4" stroke-linecap="round"/></g>`;
    return `<svg viewBox="-78 -78 156 156"${width ? ` width="${width}" height="${width}"` : ''} role="img" aria-label="森の盤">${cells}${things}${ghost}${sunMark}</svg>`;
}

export const titleArt = () => {
    const trees = Array(CELLS.length).fill(null);
    for (const [i, seat, size] of [[18, 0, 3], [8, 1, 2], [27, 2, 1], [12, 3, 2], [22, 1, 1], [31, 0, 0]]) trees[i] = { seat, size };
    return boardSvg(trees, 5, { width: 170 });
};
