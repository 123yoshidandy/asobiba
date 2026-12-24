/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 *   場面：end / count / contract / follow / trick / score
 */

import { cardHtml, backHtml, suitIcon } from './art.js';
import { contractScore, pointsOf, trickWinner, tricksNeeded } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const score = (value, text = '', best = false) => `<div class="pic-card"><span class="pic-score ${best ? 'best' : ''}">${value}</span>${note(text)}</div>`;
const row = (cards, text) => `<div class="pic-card"><span class="pic-row">${cards}</span>${note(text)}</div>`;

const SCENES = {
    end: () => pic(`${score(420, '味方', true)}${score(100, '相手')}${caption(['向かい合う2人が組', '決めた回数の合計の点が多い組の勝ち'])}`),

    count: () => {
        const hand = ['AS', 'KH', 'QD', 'JC'];
        return pic(`${row(hand.map(c => cardHtml(c)).join(''), 'A4・K3・Q2・J1')}${arrow}${score(pointsOf(hand), 'この4枚の点', true)}${caption(['全員が手札の点を言い、<b>点の多い組の、点の多い人</b>が宣言者'])}`);
    },

    contract: () => pic(`${row(cardHtml('AH') + cardHtml('QH') + cardHtml('7H'), 'ダミー（公開）')}${arrow}<div class="pic-card"><span class="pic-chip">${suitIcon('H')}</span>${note(`ハートを切り札に<br>ゲーム（${tricksNeeded('H', 'game')}トリック）`)}</div>${caption(['宣言者はダミーを見てから決める', `部分点は7、ゲームは なし${tricksNeeded('N', 'game')}・♠♥${tricksNeeded('S', 'game')}・♦♣${tricksNeeded('D', 'game')}`])}`),

    follow: () => pic(`${card('9S', '最初のスート')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('TS')}${cardHtml('KS')}${cardHtml('AD', { cls: 'pic-ng' })}</span>${ngMark('ダイヤは出せない')}</div>${caption(['スペードがあるなら、スペードを出す', 'なければ何を出してもよい'])}`),

    trick: () => {
        const trick = [{ seat: 0, card: '9S' }, { seat: 1, card: 'KS' }, { seat: 2, card: '2H' }, { seat: 3, card: 'AS' }];
        const win = trickWinner(trick, 'H');
        return pic(`<div class="pic-card">${backHtml()}</div>${trick.map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? ' 取る' : ''}`, t.seat === win ? 'pic-win' : '')).join('')}${caption(['ハートが切り札なら、<b>切り札の 2</b> がスペードの A にも勝つ'])}`);
    },

    score: () => {
        const made = contractScore('H', 'game', 10).declarer;
        const part = contractScore('N', 'part', 8).declarer;
        const down = contractScore('S', 'game', 8).defenders;
        return pic(`${score(made, '♥ゲーム 10トリック', true)}${score(part, 'なし部分点 8トリック', true)}${score(down, '♠ゲーム 2つ不足')}${caption(['上の2つは宣言した組に、右は<b>相手の組</b>に入る'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
