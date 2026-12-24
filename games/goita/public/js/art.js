/** 駒の絵（五角形は CSS で切り抜く）。字は自前の書き方 */

import { NAMES, POINTS } from './game.js';

// piece が null なら裏向き
export function komaHtml(piece, { cls = '', attrs = '', tag = 'span', mark = '' } = {}) {
    const label = piece ? `${NAMES[piece]}（${POINTS[piece]}点）` : '伏せた駒';
    const body = piece ? `<b>${NAMES[piece]}</b>` : '';
    return `<${tag} class="koma ${piece ? `k-${piece}` : 'back'} ${cls}" aria-label="${label}" ${attrs}><span class="k-face">${body}</span>${mark ? `<i class="k-mark">${mark}</i>` : ''}</${tag}>`;
}
