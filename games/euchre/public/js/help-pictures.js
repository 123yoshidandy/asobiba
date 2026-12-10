/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：end / order / second / alone / follow / trick / bower / score
 */

import { cardHtml, backHtml, suitIcon } from './art.js';
import { TARGETS, trickWinner, handScore } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '', trump = null) => `<div class="pic-card">${cardHtml(c, { cls, trump })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const suitChip = (suit, text = '') => `<div class="pic-card"><span class="pic-chip">${suitIcon(suit)}</span>${note(text)}</div>`;
const score = (value, text = '', best = false) => `<div class="pic-card"><span class="pic-score ${best ? 'best' : ''}">${value}</span>${note(text)}</div>`;

const SCENES = {
    // 終わり：先に目標の点に着いた組の勝ち
    end: () => pic(`${score(TARGETS.at(-1), '味方', true)}${score(6, '相手')}${caption([`先に<b>${TARGETS[0]}点か${TARGETS.at(-1)}点</b>に着いた組の勝ち`, '向かい合う2人が組'])}`),

    // 1周目：表向きの札のスートを切り札にするか、パス
    order: () => pic(`${card('QH', '表向きの札')}${arrow}${suitChip('H', '切り札')}${caption(['<b>切り札にする</b>か<b>パス</b>', '切り札にすると、親が表向きの札を取り、1枚を捨てる'])}`),

    // 2周目：表向きだった札のスートは選べない
    second: () => pic(`<div class="pic-card">${backHtml()}${note('伏せた札')}</div>${arrow}${['C', 'S', 'D'].map(s => suitChip(s)).join('')}<div class="pic-card"><span class="pic-chip ng">${suitIcon('H')}</span>${ngMark('選べない')}</div>${caption(['伏せた札のスート（ハート）以外から選ぶ'])}`),

    // ひとり：味方は降りて、1人で2人と戦う
    alone: () => pic(`<div class="pic-card"><span class="pic-row">${backHtml('pic-ng')}</span>${note('味方は降りる')}</div>${arrow}${score('4点', '5トリックなら', true)}${caption(['<b>ひとりで</b>、5トリックすべて取ると4点', '3・4トリックは1点'])}`),

    // 出す：最初のスートを持っていれば、それを出す
    follow: () => pic(`${card('9S', '最初のスート', '', 'H')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('TS', { trump: 'H' })}${cardHtml('KS', { trump: 'H' })}${cardHtml('AD', { cls: 'pic-ng', trump: 'H' })}</span>${ngMark('ダイヤは出せない')}</div>${caption(['スペードがあるなら、スペードを出す', 'なければ何を出してもよい'])}`),

    // トリック：切り札が出ていれば一番強い切り札、なければ最初のスートの一番高い札
    trick: () => {
        const trick = [{ seat: 0, card: '9S' }, { seat: 1, card: 'AS' }, { seat: 2, card: '9H' }, { seat: 3, card: 'KS' }];
        const win = trickWinner(trick, 'H');
        return pic(`${trick.map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? ' 取る' : ''}`, t.seat === win ? 'pic-win' : '', 'H')).join('')}${caption([`ハートが切り札なら、スペードの A より、切り札の <b>9</b> が強い`, '切り札がなければ、最初のスートで一番高い札'])}`);
    },

    // 切り札のジャック：右ジャックが一番、左ジャックが2番目
    bower: () => pic(`${card('JH', '右（最強）', 'pic-win', 'H')}${card('JD', '左（2番目）', 'pic-win', 'H')}<div class="pic-card"><span class="pic-row">${['AH', 'KH', 'QH'].map(c => cardHtml(c, { trump: 'H' })).join('')}</span>${note('そのあと A・K・Q…')}</div>${caption(['ハートが切り札なら、ハートの J が最強。同じ赤色の<b>ダイヤの J</b>が2番目で、ハートの仲間になる'])}`),

    // 得点
    score: () => {
        const rows = [[3, false, '3・4トリック'], [5, false, '5トリック'], [5, true, 'ひとりで5トリック']];
        const tokens = rows.map(([tricks, alone, text]) => score(`${handScore(0, tricks, alone).points}点`, text, true)).join('');
        return pic(`${tokens}${score(`${handScore(0, 2, false).points}点`, '取れない（相手に）')}${caption(['メーカーの組が<b>3トリック以上</b>で成功', '取れないと、相手の組に2点（ユーカー）'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}

