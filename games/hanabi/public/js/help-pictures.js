/**
 * 遊び方の図：画面と同じ札（表・裏・空きの札と、色の印）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 札の描き方は main.js の faceHtml・myCardHtml と同じ（main.js は読み込むと画面を作り始めるので、ここに写す）
 *   場面：clue / hand / play / discard / score / end
 */

import { COLOR_NAMES, MAX_CLUES, MAX_MISTAKES, maxScoreFor } from './game.js';

const sym = (color, cls = 'sym') => `<svg class="${cls}${cls === 'mark-sym' ? ` c${color}` : ''}" aria-hidden="true"><use href="#s${color}"/></svg>`;
// main.js の faceHtml と同じ。clued：ヒントで指された札（金の縁）
const face = (color, rank, extra = '') => `<span class="card face c${color}${extra}"><svg class="sym" aria-hidden="true"><use href="#s${color}"/></svg><svg class="burst" aria-hidden="true"><use href="#burst"/></svg><span class="rank">${rank}</span></span>`;
const empty = (color) => `<span class="card empty c${color}"><svg class="sym" aria-hidden="true"><use href="#s${color}"/></svg></span>`;
// main.js の myCardHtml と同じ形（自分の札の裏と、下の「まだあり得る色と数字」）
function mine({ color = null, rank = null, clued = false, colors = [], ranks = '' } = {}) {
    const known = color !== null ? ` c${color} known-color` : '';
    const inner = `${color !== null ? sym(color) : ''}<span class="rank">${rank ?? '?'}</span>`;
    return `<span class="slot"><span class="card back${known}${clued ? ' clued' : ''}">${inner}</span><span class="poss"><span class="poss-colors">${colors.map(c => sym(c, 'mark-sym')).join('')}</span><span class="poss-ranks">${ranks}</span></span></span>`;
}
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const note = (text) => `<span class="pic-note">${text}</span>`;
const unit = (body, text) => `<div class="pic-unit">${body}${text ? note(text) : ''}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const hand = (cards, extra = '') => `<div class="pic-hand${extra ? ` ${extra}` : ''}">${cards.join('')}</div>`;
const one = (card) => hand([card]);
const line = (body) => `<div class="pic-line">${body}</div>`;
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const stack = (lines) => `<div class="pic-stack">${lines.join('')}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(l => `<div>${l}</div>`).join('')}</div>`;
const dots = (n) => Array.from({ length: n }, () => '<span class="clue-dot"></span>').join('');
const fuses = (n, on) => Array.from({ length: n }, (_, i) => `<span class="fuse${i < on ? ' on' : ''}"></span>`).join('');

const SCENES = {
    // ヒント：ほかの人の手札。色を言うと、その色の札を全部指す
    clue: () => row(`${unit(hand([face(0, 3, ' clued'), face(3, 1), face(0, 5, ' clued'), face(4, 2)]), 'ほかの人の手札（見えている）')}${caption([`「${COLOR_NAMES[0]}」のヒント`, `${COLOR_NAMES[0]}の札を全部指す`, '数字のヒントも、その数字の札を全部指す'])}`),

    // 自分の札：見えない。ヒントで指された札は金の縁、下の印はまだあり得る色と数字
    hand: () => row(`${unit(hand([mine(), mine({ color: 0, clued: true, ranks: '1235' }), mine({ rank: 3, clued: true, colors: [1, 2, 3] })], 'pic-mine'), '自分の札（裏）')}${caption(['ヒントで指された札は金の縁', '下の印は、まだあり得る色と数字'])}`),

    // 出す：続きの数字なら並び、違えばミス
    play: () => row(stack([
        line(`${unit(one(face(0, 2)), '花火')}${unit(one(face(0, 3, ' pic-play')), '出す')}${arrow}${unit(one(face(0, 3)), '並ぶ')}${mark(true, '続きの数字')}`),
        line(`${unit(one(face(0, 2)), '花火')}${unit(one(face(0, 4, ' pic-play')), '出す')}${arrow}${unit(`<span class="pic-fuses">${fuses(MAX_MISTAKES, 1)}</span>`, `${MAX_MISTAKES}回で爆発`)}${mark(false, 'ミス')}`)
    ]), 'pic-play-row'),

    // 捨てる：ヒントが1つ戻る。8つのときは捨てられない
    discard: () => row(stack([
        line(`${unit(one(face(4, 2)), '捨てる')}${arrow}<span class="pic-clues">${dots(1)}</span>${note('ヒントが1つ戻る')}`),
        line(`<span class="pic-clues">${dots(MAX_CLUES)}</span>${mark(false, `${MAX_CLUES}つのときは捨てられない`)}`)
    ])),

    // 点数：各色の一番大きな数字の合計
    score: () => {
        const tops = [5, 3, 4, 2, 0];
        const total = tops.reduce((s, n) => s + n, 0);
        return row(`${hand(tops.map((n, c) => (n ? face(c, n) : empty(c))), 'pic-piles')}${caption([`${tops.map(n => n).join(' ＋ ')} ＝ <b>${total}点</b>`, `全部そろうと ${maxScoreFor('standard')}点`])}`);
    },

    // 終わり：ミス3回・山札が尽きたら・満点
    end: () => row(stack([
        line(`<span class="pic-fuses">${fuses(MAX_MISTAKES, MAX_MISTAKES)}</span><span class="pic-txt">ミス${MAX_MISTAKES}回 ${arrow} 全員の負け（0点）</span>`),
        line(`<span class="deck-icon"></span><span class="pic-txt">山札が尽きる ${arrow} あと1回ずつ</span>`),
        line(`${hand([0, 1, 2, 3, 4].map(c => face(c, 5)), 'pic-tiny')}<span class="pic-txt">${maxScoreFor('standard')}点で終わり</span>`)
    ]))
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
