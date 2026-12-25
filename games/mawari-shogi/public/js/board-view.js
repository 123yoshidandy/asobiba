/**
 * 盤の描き方（画面と遊び方の図で同じものを使う）
 * 盤は9×9の将棋盤で、外周の32マスを回る。真ん中は、振り駒を置く場所
 */

import { LAP, cellXY, isCorner, FACES } from './course.js';
import { SEAT_COLORS, goldPiece } from './art.js';

const SIZE = 100; // 1マス

// homes：参加者の陣地のマス（席の順）
export function boardSvg(homes = []) {
    let cells = '';
    for (let pos = 0; pos < LAP; pos++) {
        const { col, row } = cellXY(pos);
        const seat = homes.indexOf(pos);
        const cls = seat >= 0 ? 'cell home' : isCorner(pos) ? 'cell corner' : 'cell';
        const color = seat >= 0 ? ` style="--c:${SEAT_COLORS[seat]}"` : '';
        cells += `<rect class="${cls}" data-cell="${pos}" x="${col * SIZE}" y="${row * SIZE}" width="${SIZE}" height="${SIZE}"${color}/>`;
    }
    // 進む向きの矢印（右の辺は上へ）
    const arrows = '<g class="arrows"><path d="M850 520v-60m-18 20 18-20 18 20"/><path d="M480 50h-60m20-18-20 18 20 18"/>'
        + '<path d="M50 380v60m-18-20 18 20 18-20"/><path d="M420 850h60m-20-18 20 18-20 18"/></g>';
    let lines = '';
    for (let i = 0; i <= 9; i++) lines += `M${i * SIZE} 0V900M0 ${i * SIZE}H900`;
    return `<svg class="board-svg" viewBox="-6 -6 912 912" aria-hidden="true">
        <rect class="wood" x="-6" y="-6" width="912" height="912" rx="10"/>${cells}
        <path class="grid" d="${lines}"/>${arrows}
        <g class="throw"></g></svg>`;
}

// 真ん中に置く振り駒。seed は置き方の見た目だけを変える
export function throwSvg(thrown, seed = 0) {
    if (!thrown) return '<text class="throw-note" x="450" y="470">金将4枚を振って進む</text>';
    const spots = [[320, 330], [580, 310], [330, 540], [590, 550]];
    const pile = [[420, 420], [470, 400], [440, 470], [500, 450]];
    const pieces = thrown.faces.map((face, i) => {
        const [x, y] = thrown.spill ? pile[i] : spots[i];
        const tilt = ((seed * 7 + i * 13) % 17) - 8 + (thrown.spill ? i * 37 : 0);
        const caption = thrown.spill ? '' : `<text class="throw-cap" y="92">${FACES[face].label}</text>`;
        return `<g transform="translate(${x} ${y})"><g class="toss" style="--d:${i * 40}ms"><g transform="rotate(${tilt}) scale(1.25)">${goldPiece(face)}</g></g>${caption}</g>`;
    }).join('');
    const total = thrown.spill ? '重なった' : thrown.value === 0 ? '0' : `${thrown.value}進む`;
    return `${pieces}<text class="throw-total" x="450" y="725">${total}</text>`;
}

// 盤の割合で表した駒の位置（同じマスの駒はずらす）。asleep は内側へ寄せる
export function tokenPosition(seat, pos, asleep = false) {
    const { col, row } = cellXY(pos);
    const offsets = [[-0.16, -0.14], [0.16, -0.14], [-0.16, 0.16], [0.16, 0.16]];
    const [dx, dy] = offsets[seat % 4];
    const inward = asleep ? 0.55 : 0;
    const ix = col === 0 ? inward : col === 8 ? -inward : 0;
    const iy = row === 0 ? inward : row === 8 ? -inward : 0;
    return { left: ((col + 0.5 + dx + ix) / 9) * 100, top: ((row + 0.5 + dy + iy) / 9) * 100 };
}
