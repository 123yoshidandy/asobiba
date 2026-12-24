/**
 * 絵（すべて自作の SVG）
 * 盤は木の板に、3つの入れ子の正方形と、辺の真ん中を結ぶ4本の線。駒は象牙色（白）と黒檀色（黒）の厚みのある丸い駒
 * 駒の絵は symbol として一度だけページに入れ、use で使い回す。盤の線は、盤の幅を 100 とした座標（viewBox 0 0 100 100）で描く
 */

import { COORDS, COLOR_NAME, morrisOf } from './rules.js';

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
        <ellipse cx="37" cy="31" rx="16" ry="9" fill="url(#g-black-hi)" transform="rotate(-28 37 31)"/>`,
    // ミルの中の駒（取れない）の印：盾
    shield: '<path d="M50 8 84 20v26c0 22-14 38-34 46C30 84 16 68 16 46V20z" fill="#f0d78e" stroke="#5b3d12" stroke-width="7" stroke-linejoin="round"/><path d="M50 26v50M30 44h40" stroke="#5b3d12" stroke-width="7" stroke-linecap="round" fill="none"/>'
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

export const shieldSvg = () => '<svg class="shield" viewBox="0 0 100 100" aria-hidden="true"><use href="#s-shield"/></svg>';

// 盤の座標：幅を 100 として、線の格子は端から 9 の余白を取った 82 の幅を6等分する
const MARGIN = 9;
export const GRID_STEP = (100 - MARGIN * 2) / 6;
export const gridPos = (v) => MARGIN + v * GRID_STEP;
// 点の位置（%）。盤の幅・高さに対する割合
export const ptPos = (pt) => ({ x: gridPos(COORDS[pt][0]), y: gridPos(COORDS[pt][1]) });

const LINE = '#4a2c14';

/**
 * 盤の線（SVG）
 * mills：そろっているミルの点の組の配列（金の線で重ねる）、fresh：その中で、今できたばかりのミルの番号の集まり
 */
export function boardSvg({ mills = [], fresh = [], men = 9 } = {}) {
    const p = gridPos;
    const squares = (men === 6 ? [0, 2] : [0, 1, 2]).map(r => `<rect x="${p(r)}" y="${p(r)}" width="${p(6 - r) - p(r)}" height="${p(6 - r) - p(r)}"/>`).join('');
    const spokes = [[3, 0, 3, 2], [3, 4, 3, 6], [0, 3, 2, 3], [4, 3, 6, 3]].map(([x1, y1, x2, y2]) => `<line x1="${p(x1)}" y1="${p(y1)}" x2="${p(x2)}" y2="${p(y2)}"/>`).join('');
    // 12 の駒の盤は、角どうしを斜めに結ぶ
    const diagonals = men === 12
        ? [[0, 0, 2, 2], [6, 0, 4, 2], [6, 6, 4, 4], [0, 6, 2, 4]].map(([x1, y1, x2, y2]) => `<line x1="${p(x1)}" y1="${p(y1)}" x2="${p(x2)}" y2="${p(y2)}"/>`).join('')
        : '';
    const dots = morrisOf(men).points.map(pt => COORDS[pt]).map(([x, y]) => `<circle cx="${p(x)}" cy="${p(y)}" r="1.5" fill="${LINE}" stroke="none"/>`).join('');
    const lit = mills.map((pts, i) => {
        const [a, b, c] = pts.map(ptPos);
        const d = `M${a.x} ${a.y}L${b.x} ${b.y}L${c.x} ${c.y}`;
        return `<path class="mill-line${fresh.includes(i) ? ' fresh' : ''}" d="${d}"/>`;
    }).join('');
    return `<svg class="board-lines" viewBox="0 0 100 100" aria-hidden="true"><g fill="none" stroke="${LINE}" stroke-width="1" stroke-linejoin="round" stroke-linecap="round">${squares}${spokes}${diagonals}</g>${dots}${lit}</svg>`;
}

/**
 * 小さな盤（タイトルの絵と遊び方の図）。盤と同じ線・駒で描く
 *   pieces：{ 点の番号: 色 }
 *   marks：{ 点の番号: 印 }。target 置ける・動かせる先／mill そこでミルができる／remove 取れる駒（✕）／guard 取れない駒（盾）／put 今置いた・動かした駒（金の枠）／from 動かす駒
 *   mills：そろっているミルの点の組（金の線）
 */
export function miniBoard({ pieces = {}, marks = {}, mills = [], cls = '' } = {}) {
    const pts = new Set([...Object.keys(pieces), ...Object.keys(marks)].map(Number));
    const cells = [...pts].map(pt => {
        const { x, y } = ptPos(pt);
        const mark = marks[pt];
        const piece = pieces[pt] ? stoneSvg(pieces[pt]) : '';
        const extra = mark === 'remove' ? '<span class="pic-x">✕</span>' : mark === 'guard' ? shieldSvg() : '';
        return `<span class="mp${mark ? ` m-${mark}` : ''}" style="left:${x}%;top:${y}%">${piece}${extra}</span>`;
    }).join('');
    return `<span class="mini ${cls}" aria-hidden="true">${boardSvg({ mills })}${cells}</span>`;
}
