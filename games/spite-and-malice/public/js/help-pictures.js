/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / build / wild / sources / discard / tip
 * 出せるかどうかは、ゲームの判定（canBuild）で決める
 */

import { cardHtml } from './art.js';
import { canBuild, valueName } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const one = (card, text, cls = '') => `<div class="pic-card">${cardHtml(card, { cls })}${text}</div>`;
// 積んだ山：下から順に、少しずつずらして重ねる
const stack = (cards, text = '', cls = '') => `<div class="pic-card"><span class="pic-stack ${cls}">${cards.map(card => cardHtml(card)).join('')}</span>${note(text)}</div>`;
const slot = (text) => `<div class="pic-card"><span class="pic-empty" aria-hidden="true"></span>${note(text)}</div>`;

const SCENES = {
    // 目的：個人の山札を先に出し切った人の勝ち
    goal: () => pic(`${one('7H', note('個人の山札の上'))}${arrow}${slot('真ん中の山へ')}${caption(['個人の山札は、一番上だけが見える', '<b>全部出し切った人が勝ち</b>'])}`),

    // 組み上げ：A から順に1つずつ。次の数だけが出せる
    build: () => {
        const pile = ['AS', '2H', '3S'];
        const ok = '4D';
        const ng = '6C';
        return pic(`${stack(pile, '山（3まで）')}${arrow}${one(ok, mark(canBuild(ok, pile), '次の4'), 'pic-pick')}${one(ng, mark(canBuild(ng, pile), '6は飛ばせない'), 'pic-ng')}${caption(['A、2、3…と1つずつ大きく重ねる', '<b>Q を重ねたら、山が片づく</b>'])}`);
    },

    // K：どの数にもなれる
    wild: () => {
        const pile = ['AS', '2H', '3S', '4D'];
        return pic(`${stack(pile, '山（4まで）')}${arrow}${one('KC', mark(canBuild('KC', pile), '5として'), 'pic-pick')}${arrow}${stack([...pile, 'KC'], `次は ${valueName(6)}`)}${caption(['K は、次に要る数の代わりになる', '出した山の、数として数える'])}`);
    },

    // 出せる札の元：手札・個人の山札・捨て札の山の上
    sources: () => pic(`<div class="pic-card"><span class="pic-row tight">${['3H', '9S', '5C'].map(card => cardHtml(card)).join('')}</span>${note('手札')}</div>${one('6D', note('個人の山札'))}${one('JS', note('捨て札の山の上'))}${arrow}${slot('真ん中の山')}${caption(['この3か所から、何枚でも出せる', '手札を出し切ったら、5枚引き直す'])}`),

    // 番の終わり：手札を1枚、自分の捨て札の山へ
    discard: () => pic(`${one('8D', note('手札の1枚'), 'pic-pick')}${arrow}${stack(['QH', '9C'], '捨て札の山')}${caption(['出し終えたら、手札を1枚捨てて番を終える', '捨て札の山は4つ。どれでもよい'])}`),

    // 捨て札のこつ：大きい札の上に小さい札を重ねる
    tip: () => {
        const good = ['9H', '7S', '4C'];
        return pic(`${stack(good, '上から 4・7・9')}${arrow}${one('4C', mark(true, '4'), 'pic-pick')}${one('7S', mark(true, '次に7'), 'pic-pick')}${one('9H', mark(true, 'その次に9'), 'pic-pick')}${caption(['大きい数の上に、小さい数を重ねる', '上から順に、小さい数から出していける'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
