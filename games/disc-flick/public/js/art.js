/**
 * 絵（すべて自作の SVG）。タイトルの絵・遊び方の図・点の表の円盤
 */
import { BOARD_R, RING15, RING10, DISC_R, HOLE_R, PEG_R, PEGS } from './physics.js';

// 円盤1つの SVG の中身（席0は黒檀に白い輪、席1は白木に黒い点）
export function discParts(seat, x, y, r = DISC_R) {
    const body = `<circle cx="${x}" cy="${y}" r="${r}" fill="${seat === 0 ? '#2b2320' : '#f6ead0'}" stroke="${seat === 0 ? '#0d0907' : '#8a6a3c'}" stroke-width="${r * 0.14}"/>`;
    const mark = seat === 0
        ? `<circle cx="${x}" cy="${y}" r="${r * 0.52}" fill="none" stroke="#f1e3c6" stroke-width="${r * 0.14}"/>`
        : `<circle cx="${x}" cy="${y}" r="${r * 0.32}" fill="#2b2320"/>`;
    return body + mark;
}

export const discIcon = (seat, px = 18) => `<svg class="disc-icon" viewBox="-55 -55 110 110" width="${px}" height="${px}" aria-hidden="true">${discParts(seat, 0, 0)}</svg>`;

// 盤の SVG。view：描く範囲 [x, y, 幅, 高さ]、discs：[{ seat, x, y }]、paths：[{ points, color }]、marks：[{ x, y }]（金の輪）
export function boardSvg({ view = [-1060, -1060, 2120, 2120], width = 180, discs = [], paths = [], marks = [], label = '盤' } = {}) {
    const k = Math.SQRT1_2;
    const lines = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sy]) => `<line x1="${sx * RING10 * k}" y1="${sy * RING10 * k}" x2="${sx * BOARD_R * k}" y2="${sy * BOARD_R * k}"/>`).join('');
    const rings = [BOARD_R, RING10, RING15].map(r => `<circle r="${r}" fill="none"/>`).join('');
    const pegs = PEGS.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${PEG_R * 1.3}" fill="#3d3a37"/>`).join('');
    const tracks = paths.map(p => `<polyline points="${p.points.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`).join(' ')}" fill="none" stroke="${p.color ?? '#a4161a'}" stroke-width="16" stroke-dasharray="40 30"/>`).join('');
    const height = Math.round(width * view[3] / view[2]);
    return `<svg viewBox="${view.join(' ')}" width="${width}" height="${height}" role="img" aria-label="${label}">
        <circle r="1040" fill="#e3bd7e"/><g stroke="#6b4320" stroke-width="12">${rings}${lines}</g><circle r="${HOLE_R}" fill="#1b0f08"/>${pegs}${tracks}
        ${discs.map(d => discParts(d.seat, d.x, d.y)).join('')}${marks.map(m => `<circle cx="${m.x}" cy="${m.y}" r="${DISC_R * 1.4}" fill="none" stroke="#e08a00" stroke-width="18"/>`).join('')}</svg>`;
}

export const titleArt = () => boardSvg({
    width: 190,
    discs: [{ seat: 0, x: -30, y: -190 }, { seat: 1, x: 190, y: 90 }, { seat: 1, x: -420, y: -260 }, { seat: 0, x: 260, y: 560 }, { seat: 0, x: 0, y: 0 }]
});
