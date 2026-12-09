/**
 * 遊び方の図：画面と同じカード・山札・手（cardSvg・backSvg・handSvg）と、場の山で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：flip / jack / take / miss / last / pair / end
 */

import { cardSvg, backSvg, handSvg } from './card-art.js';
import { makeCard, JACK } from './game.js';

// スート（0 スペード・1 ハート・2 ダイヤ・3 クラブ）と数から、カードを作る
const c = (suit, rank) => makeCard(suit, rank);
const card = (id, extra = '') => `<div class="card${extra ? ` ${extra}` : ''}">${cardSvg(id)}</div>`;
const deck = (extra = '') => `<div class="card pic-deck${extra ? ` ${extra}` : ''}">${backSvg()}</div>`;
const hand = () => `<div class="pic-hand">${handSvg()}</div>`;
// 場の山：古い順に、少しずつずらして重ねる
const pile = (ids, hit = false) => `<div class="pic-pile">${ids.map((id, i) => card(id, hit && i === ids.length - 1 ? 'pic-hit' : '')).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const note = (text) => `<span class="pic-note">${text}</span>`;
const unit = (body, text) => `<div class="pic-unit">${body}${text ? note(text) : ''}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines, extra = '') => `<div class="pic-cap${extra ? ` ${extra}` : ''}">${lines.map(l => `<div>${l}</div>`).join('')}</div>`;

const SCENES = {
    // 自分の山札の一番上を、場の真ん中にめくる
    flip: () => row(`${unit(deck(), '自分の山札')}${arrow}${unit(pile([c(2, 5), c(3, 9)]), '場の山')}${caption(['順番に1枚ずつ、', '表にして重ねる'], 'fit')}`),

    // 場の一番上がジャックなら、いちばん早く押す
    jack: () => row(`${unit(pile([c(1, 4), c(0, 12), c(0, JACK)], true), 'ジャックが出た')}${arrow}${unit(hand(), '早く押す！')}${caption(['いちばん早く押した人が', '勝ち'], 'fit')}`),

    // 押せたら、場のカードを全部もらう
    take: () => row(`${unit(hand(), '押せた')}${arrow}${unit(pile([c(1, 4), c(0, 12), c(0, JACK)]), '場の山 全部')}${arrow}${unit(deck(), '山札の下へ')}`),

    // お手つき：ジャックでないのに押したら、ほかの全員に1枚ずつ払う
    miss: () => row(`${unit(pile([c(2, 7), c(3, 3)]), 'ジャックではない')}<span class="pic-arrow ng" aria-hidden="true">✕</span>${caption(['押したら、ほかの全員に', '1枚ずつ払う'], 'fit')}<div class="pic-pays">${['A', 'B', 'C'].map(n => unit(deck('pic-small'), n)).join('')}</div>`),

    // 山札がなくなったら、ラストチャンス：次のジャックを押せたら復活、押せなければ脱落
    last: () => row(`${unit('<div class="card pic-none"></div>', '山札なし')}${arrow}${unit(pile([c(3, JACK)], true), '次のジャック')}${caption([`${mark(true, '押せたら復活')}`, `${mark(false, '押せなければ脱落')}`])}`),

    // 設定：同じ数字が続いたときも押す
    pair: () => row(`${unit(pile([c(0, 7), c(2, 7)], true), '7 のあとに 7')}${arrow}${unit(hand(), 'ONなら押す')}${caption(['設定「同じ数字が続いたとき', 'も押す」をONにしたとき'], 'fit')}`),

    // 終わり：全部のカードを集めた人の勝ち
    end: () => row(`${unit(deck(), '52枚すべて')}${arrow}${mark(true, '勝ち')}${caption(['時間切れなら、', '山札の枚数が多い人の勝ち'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
