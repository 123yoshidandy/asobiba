/**
 * 画面と遊び方の図で共通の部品（駒・ヒットとブローの表示）
 * 駒は、色に加えて図柄（星・三角・四角など）を重ね、色だけに頼らず見分けられるようにする
 * 図柄の symbol（#g0〜#g6）は index.html にある
 */

import { COLOR_NAMES } from './game.js';

// 駒。tag は button（押せる）か span（見るだけ）。cls は class の追加、attrs はそのほかの属性
export const pegHtml = (color, { tag = 'span', cls = '', attrs = '' } = {}) =>
    `<${tag} class="peg c${color}${cls ? ` ${cls}` : ''}"${tag === 'button' ? ' type="button"' : ''} aria-label="${COLOR_NAMES[color]}" ${attrs}>` +
    `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><use href="#g${color}"/></svg></${tag}>`;

// 空きの穴（伏せた答えにも使う。mark があれば中に文字を入れる）
export const holeHtml = (mark = '') => `<span class="peg hole" aria-hidden="true">${mark}</span>`;

// ヒットとブロー。● がヒット（位置も色も合う）、○ がブロー（色だけ合う）。数字でも出す
export const feedbackHtml = (hit, blow) => `<span class="fb" role="img" aria-label="ヒット${hit} ブロー${blow}">` +
    `<span class="fb-n"><i class="dot hit"></i>${hit}</span><span class="fb-n"><i class="dot blow"></i>${blow}</span></span>`;

// 1回分の予想の行（履歴・図で共通）。list なら一覧の項目として読ませる。嘘の答えと分かっている行は、番号の代わりに「嘘」
export const guessRowHtml = (guess, { solved = false, fresh = false, index = null, list = false } = {}) =>
    `<div class="hrow${solved ? ' solved' : ''}${fresh ? ' fresh' : ''}${guess.truth ? ' lied' : ''}"${list ? ' role="listitem"' : ''}>${index === null ? '' : `<span class="hnum">${guess.truth ? '嘘' : index}</span>`}` +
    `<span class="hpegs">${guess.code.map(color => pegHtml(color)).join('')}</span>${feedbackHtml(guess.hit, guess.blow)}</div>`;
