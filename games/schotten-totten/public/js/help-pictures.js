/**
 * 遊び方の図：画面と同じ手札のカード（cardHtml）・石の上の札（chipHtml）・境界石（.stone）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：play / limit / claim / tie / win / joker / mud
 */

import { cardHtml, chipHtml } from './art.js';
import { clanId } from './formation.js';
import { STONES, STONES_TO_WIN, ADJACENT_TO_WIN, TACTIC_NAMES } from './game.js';

// 氏族カード（色 c＝0〜5、数 v＝1〜9）。手札の札と、石の上の札
const hand = (c, v, note = '', cls = '') => `<div class="pic-card">${cardHtml(clanId(c, v), { cls })}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const tactic = (name, note = '') => `<div class="pic-card">${cardHtml(name)}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const chip = (c, v, cls = '') => chipHtml({ card: clanId(c, v), c, v }, { cls });
// ui.js の renderBoard と同じ、石と両側の札
const side = (chips) => `<div class="pic-side">${chips.join('')}</div>`;
const stone = (n, { owner = '', mark = '', modes = '' } = {}) => `<div class="stone ${owner}"><span>${n}</span>${modes ? `<span class="modes"><span class="mode">${modes}</span></span>` : ''}${mark}</div>`;
const col = (op, mid, me) => `<div class="pic-col">${op}${mid}${me}</div>`;
const arrow = (mark = '→') => `<span class="pic-arrow" aria-hidden="true">${mark}</span>`;
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ng = '<span class="pic-mark ng">✕ 出せない</span>';
const sum = (a) => a.reduce((s, v) => s + v, 0);
// 9つの境界石の列。取った石（mine）を金色で
const stones = (mine) => `<div class="pic-stones">${Array.from({ length: STONES }, (_, i) => stone(i + 1, { owner: mine.includes(i) ? 'mine' : '' })).join('')}</div>`;

const SCENES = {
    // 出す：手札から1枚を、自分の側の境界石に
    play: () => pic(`${hand(0, 6, '手札', 'picked')}${arrow()}${col(side([chip(4, 2)]), stone(4), side([chip(0, 4), chip(0, 5), chip(0, 6, 'pic-new')]))}${caption(['手札から1枚を、<b>自分の側</b>の境界石に出す'])}`),

    // 3枚まで
    limit: () => pic(`${col(side([chip(1, 8), chip(3, 3)]), stone(6), side([chip(2, 2), chip(5, 7), chip(0, 9)]))}${hand(4, 5, '4枚目', 'pic-ng')}${ng}${caption(['各石に<b>3枚まで</b>'])}`),

    // 主張：3枚そろって、相手より強ければ、その石を取れる
    claim: () => pic(`${col(side([chip(4, 2), chip(1, 7), chip(0, 9)]), stone(3, { mark: '<span class="claim">主張</span>' }), side([chip(0, 4), chip(0, 5), chip(0, 6)]))}${caption(['自分は<b>同色の連番</b>、相手は<b>合計</b>だけ', '3枚そろっていて、相手より強いので、その石を取れる（<b>主張</b>）'])}`),

    // 同じ種類なら、合計が大きい方
    tie: () => {
        const mine = [[2, 2], [2, 5], [2, 9]];
        const theirs = [[4, 1], [4, 4], [4, 7]];
        const row = (list, label) => `<div class="pic-row"><span class="pic-who">${label}</span>${list.map(([c, v]) => chip(c, v)).join('')}<span class="pic-sum">${sum(list.map(([, v]) => v))}</span></div>`;
        return pic(`<div class="pic-stack">${row(mine, '自分 同色')}${row(theirs, '相手 同色')}</div>${caption(['同じ種類なら、数の<b>合計</b>が大きい方が強い', 'それも同じなら、先に3枚そろえた方の勝ち'])}`);
    },

    // 勝ち：5つ、または隣り合う3つ
    win: () => pic(`<div class="pic-stack">${stones([0, 2, 4, 6, 8])}${stones([3, 4, 5])}</div>${caption([`<b>${STONES_TO_WIN}つ</b>取る`, `または<b>隣り合う${ADJACENT_TO_WIN}つ</b>取る`])}`),

    // ジョーカー：色と数を選んで、氏族カードの代わりに出す
    joker: () => pic(`${tactic('joker1', TACTIC_NAMES.joker1)}${arrow()}${chipHtml({ card: 'joker1', c: 3, v: 8 })}${caption(['色と数を選んで出す', '緑8として使う（1人1枚まで）'])}`),

    // 泥んこ合戦：その石は4枚ずつ
    mud: () => pic(`${col(side([chip(1, 3)]), stone(5, { modes: '泥' }), side([chip(3, 1), chip(4, 4), chip(0, 8), chip(2, 5)]))}${caption([`${TACTIC_NAMES.mud}をその石に出すと、その石は<b>4枚ずつ</b>`])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
