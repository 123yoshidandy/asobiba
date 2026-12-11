/**
 * 絵（すべて自作の SVG）
 * 盤は砂色の木の板に、5列×5行のマス（くぼみ）。駒は象牙色（白）と黒檀色（黒）の厚みのある丸い駒
 * 駒の絵は symbol として一度だけページに入れ、use で使い回す。盤の線は、1マスを 10 とした座標（viewBox 0 0 50 50）で描く
 */

import { COORDS, COLS, ROWS, COLOR_NAME } from './rules.js';

export { COLOR_NAME };

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

// 駒（viewBox 0 0 100 100。中心 50,50、半径 42。下に薄い影と、厚み）
const PIECES = {
    white: `<ellipse cx="50" cy="58" rx="42" ry="38" fill="rgba(0,0,0,.4)"/>
        <circle cx="50" cy="54" r="42" fill="#a89b7e"/>
        <circle cx="50" cy="48" r="42" fill="url(#g-white)"/>
        <circle cx="50" cy="48" r="42" fill="none" stroke="rgba(110,98,72,.7)" stroke-width="2"/>
        <circle cx="50" cy="48" r="27" fill="none" stroke="rgba(150,136,104,.55)" stroke-width="2.4"/>
        <ellipse cx="37" cy="31" rx="16" ry="9" fill="url(#g-white-hi)" transform="rotate(-28 37 31)"/>`,
    black: `<ellipse cx="50" cy="58" rx="42" ry="38" fill="rgba(0,0,0,.45)"/>
        <circle cx="50" cy="54" r="42" fill="#0c0807"/>
        <circle cx="50" cy="48" r="42" fill="url(#g-black)"/>
        <circle cx="50" cy="48" r="42" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="2"/>
        <circle cx="50" cy="48" r="27" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="2.4"/>
        <ellipse cx="37" cy="31" rx="16" ry="9" fill="url(#g-black-hi)" transform="rotate(-28 37 31)"/>`
};

const DEFS = `
    <radialGradient id="g-white" cx=".36" cy=".3" r=".9"><stop offset="0" stop-color="#fffdf5"/><stop offset=".55" stop-color="#efe6cf"/><stop offset="1" stop-color="#cdbf9c"/></radialGradient>
    <radialGradient id="g-white-hi"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <radialGradient id="g-black" cx=".36" cy=".3" r=".9"><stop offset="0" stop-color="#5e4a3e"/><stop offset=".5" stop-color="#2a1f19"/><stop offset="1" stop-color="#0d0908"/></radialGradient>
    <radialGradient id="g-black-hi"><stop offset="0" stop-color="#fff" stop-opacity=".34"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pieces = Object.entries(PIECES).map(([key, body]) => `<symbol id="s-${key}" viewBox="0 0 100 100">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pieces}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 駒1つ（color：1 白・2 黒）
export const stoneSvg = (color, cls = '') => `<svg class="stone ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#s-${color === 1 ? 'white' : 'black'}"/></svg>`;


// 盤の座標：幅を 100%・高さを 100% として、マスの中心（%）。盤は正方形で、1マスも正方形
export const cellX = (x) => (x + 0.5) / COLS * 100;
export const cellY = (y) => (y + 0.5) / ROWS * 100;
export const ptPos = (pt) => ({ x: cellX(COORDS[pt][0]), y: cellY(COORDS[pt][1]) });

// 盤の SVG の座標（1マス 10）
const U = 10;
const mid = ([x, y]) => [x * U + U / 2, y * U + U / 2];

/**
 * 盤の絵（SVG）：マスのくぼみと、そろった勝ちの並び（金の線か枠）
 * wins：[{ kind: 'line' | 'square', pts }]。fresh：今できたばかり（光らせる）
 */
export function boardSvg({ wins = [], fresh = false } = {}) {
    const cells = COORDS.map(([x, y]) => `<rect class="hole" x="${x * U + 0.9}" y="${y * U + 0.9}" width="${U - 1.8}" height="${U - 1.8}" rx="1.6"/>`).join('');
    const lit = wins.map(({ kind, pts }) => {
        const cls = fresh ? ' fresh' : '';
        if (kind === 'square') {
            const [x0, y0] = COORDS[pts[0]];
            return `<rect class="win-square${cls}" x="${x0 * U + 1.4}" y="${y0 * U + 1.4}" width="${2 * U - 2.8}" height="${2 * U - 2.8}" rx="3"/>`;
        }
        const a = mid(COORDS[pts[0]]);
        const d = mid(COORDS[pts.at(-1)]);
        return `<path class="win-line${cls}" d="M${a[0]} ${a[1]}L${d[0]} ${d[1]}"/>`;
    }).join('');
    return `<svg class="board-lines" viewBox="0 0 ${COLS * U} ${ROWS * U}" preserveAspectRatio="none" aria-hidden="true">${cells}${lit}</svg>`;
}

/**
 * 小さな盤（タイトルの絵と遊び方の図）。盤と同じ形・駒で描く
 *   pieces：{ マスの番号: 色 }
 *   marks：{ マスの番号: 印 }。target 動かせる先／put 今置いた・動かした駒（金の枠）／from 動かす駒／ng 置けない・勝てない
 *   wins：そろっている勝ちの並び（金の線か枠）
 */
export function miniBoard({ pieces = {}, marks = {}, wins = [], cls = '' } = {}) {
    const pts = new Set([...Object.keys(pieces), ...Object.keys(marks)].map(Number));
    const cells = [...pts].map(pt => {
        const { x, y } = ptPos(pt);
        const mark = marks[pt];
        const piece = pieces[pt] ? stoneSvg(pieces[pt]) : '';
        return `<span class="mp${mark ? ` m-${mark}` : ''}" style="left:${x}%;top:${y}%">${piece}</span>`;
    }).join('');
    return `<span class="mini ${cls}" aria-hidden="true">${boardSvg({ wins })}${cells}</span>`;
}
