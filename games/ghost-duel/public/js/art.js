/**
 * 絵（すべて自作の SVG）
 * おばけは、良い（丸い頭・にこにこ・青い丸）と、悪い（角・つり目・赤いばつ）を、色だけでなく形でも見分けられるように描く
 * 正体の分からない相手のおばけは「？」。体の色は、手前の人（白）と向こうの人（藤色）で分ける
 */

import { CELLS, SIDE, GOOD, BAD, EXITS } from './rules.js';

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>'
};

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">${lines}</svg>`;
}

// 体の色：[中, 縁]。0 は手前（自分）、1 は向こう（相手）
const BODY = [['#fbf8ff', '#5b5580'], ['#b7a6e8', '#35295e']];

/**
 * おばけ1体。type：'good'・'bad'・null（正体が分からない）。side：0（手前の色）・1（向こうの色）
 */
export function ghostSvg(type, side = 0, cls = '') {
    const [fill, edge] = BODY[side];
    const horns = type === BAD ? `<path d="M24 34L17 6L42 22ZM76 34L83 6L58 22Z" fill="#c8362c" stroke="#5d100b" stroke-width="3" stroke-linejoin="round"/>` : '';
    const body = `<path d="M17 92V50C17 27 31 14 50 14S83 27 83 50V92L72 83L61 93L50 83L39 93L28 83Z" fill="${fill}" stroke="${edge}" stroke-width="4" stroke-linejoin="round"/>`;
    let face;
    if (type === GOOD) {
        face = `<path d="M30 42q7-9 14 0M56 42q7-9 14 0" fill="none" stroke="#1c1836" stroke-width="5" stroke-linecap="round"/>
            <circle cx="50" cy="65" r="15" fill="#1f7ae0" stroke="#08306b" stroke-width="3"/><circle cx="50" cy="65" r="6" fill="#fff"/>`;
    } else if (type === BAD) {
        face = `<path d="M29 36L45 45M71 36L55 45" stroke="#1c1836" stroke-width="6" stroke-linecap="round"/>
            <path d="M39 55L61 77M61 55L39 77" stroke="#d0342a" stroke-width="10" stroke-linecap="round"/>`;
    } else {
        face = `<text x="50" y="70" text-anchor="middle" font-size="46" font-weight="800" font-family="sans-serif" fill="#1c1836">？</text>`;
    }
    return `<svg class="ghost ${cls}" viewBox="0 0 100 100" aria-hidden="true">${horns}${body}${face}</svg>`;
}

export const typeName = (type) => (type === GOOD ? '良いおばけ' : type === BAD ? '悪いおばけ' : '正体の分からないおばけ');

/**
 * 小さな盤（タイトルの絵と遊び方の図）
 *   ghosts：{ マス: [type, side] }、marks：{ マス: 印 }（target 動ける先・exit 出口・win）
 */
export function miniBoard({ ghosts = {}, marks = {}, cls = '' } = {}) {
    const exits = EXITS.flat();
    const cells = Array.from({ length: CELLS }, (_, c) => {
        const classes = ['mc', (c + Math.floor(c / SIDE)) % 2 ? 'odd' : '', exits.includes(c) ? 'exit' : '', marks[c] ? `m-${marks[c]}` : ''].join(' ');
        return `<span class="${classes}">${ghosts[c] ? ghostSvg(...ghosts[c]) : ''}</span>`;
    }).join('');
    return `<span class="mini ${cls}" aria-hidden="true">${cells}</span>`;
}
