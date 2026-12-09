/**
 * 遊び方の図：盤と同じ部品（羅紗の色のマス・stoneSvg の石・置けるマスの印）で、小さな盤の場面を描く
 * ui.js の renderHelp の文字列に ${pic('flip')} の形で入れる（docs/help-pictures.md）
 *   場面：flip / lines / chain / legal
 */

import { stoneSvg } from './art.js';

// 小さな盤。rows の1文字が1マス：X 黒・O 白・. 空き・A 黒（今置いた石。金の枠）・F 黒（返った石。金の点）・h 置けるマス・x 置けないマス（✕）
function grid(rows) {
    const w = rows[0].length;
    const cells = rows.join('').split('').map(ch => {
        const inner = ch === 'X' || ch === 'A' || ch === 'F' ? stoneSvg(1) : ch === 'O' ? stoneSvg(2)
            : ch === 'h' ? '<span class="pic-hint"></span>' : ch === 'x' ? '<span class="pic-x">✕</span>' : '';
        const dot = ch === 'F' ? '<span class="pic-dot"></span>' : '';
        return `<span class="pic-cell${ch === 'A' ? ' put' : ''}">${inner}${dot}</span>`;
    }).join('');
    return `<span class="pic-grid" style="grid-template-columns: repeat(${w}, var(--pc))" aria-hidden="true">${cells}</span>`;
}

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // はさんだ石が返る
    flip: () => `<div class="pic">${panel(`${grid(['XOO.'])}${arrow}${grid(['XFFA'])}`)}${caption([
        '置いた石（金の枠）と自分の石で<b>はさんだ白</b>が黒に返る'
    ])}</div>`,

    // 縦・横・斜めのどの向きでも、はさめた分はすべて返る
    lines: () => `<div class="pic">${panel(`${grid(['X..X', '.O.O', '..OO', 'XOO.'])}${arrow}${grid(['X..X', '.F.F', '..FF', 'XFFA'])}`)}${caption([
        '縦・横・斜めの<b>全部の向き</b>で返る'
    ])}</div>`,

    // 返った石が別の石をはさんでも、その石は返らない
    chain: () => `<div class="pic">${panel(`${grid(['.OX', '.O.', '.X.'])}${arrow}${grid(['AFX', '.O.', '.X.'])}`)}${caption([
        '返った石（金の点）と下の黒で白をはさんでも、<b>その白は返らない</b>'
    ])}</div>`,

    // 置けるのは、はさめるマスだけ
    legal: () => `<div class="pic">${panel(grid(['xh..', 'hOX.', '.XOh', '..h.']))}${caption([
        '黒が置けるのは、はさめるマス（点の所）だけ',
        '✕のマスは、はさめないので置けない',
        '置けるマスがないときだけパス'
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
