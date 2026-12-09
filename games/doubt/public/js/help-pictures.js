/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / play / bluff / doubt / result / joker / win
 * 本当かどうかは、ゲームの判定（matches）で決める
 */

import { cardHtml, backHtml } from './art.js';
import { JOKER, matches, rankName } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (cards, text = '', cls = '') => `<div class="pic-card"><span class="pic-row ${cls}">${cards.join('')}</span>${note(text)}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const backs = (count) => Array.from({ length: count }, () => backHtml());
const faces = (cards, rank) => cards.map(c => cardHtml(c, { cls: matches(c, rank) ? 'pic-pick' : 'pic-ng' }));

const SCENES = {
    // 目的：手札を先になくした人の勝ち
    goal: () => pic(`${row(['5S', '5H', '7D', 'KC'].map(c => cardHtml(c)), '手札', 'tight')}${arrow}<div class="pic-card"><span class="pic-score best">0枚</span>${note('勝ち')}</div>${caption(['手札を<b>先になくした</b>人の勝ち', 'カードは裏向きで出すので、うそもつける'])}`),

    // 出す：言われた数字のカードを裏向きで出す
    play: () => {
        const rank = 6;
        const hand = ['2C', '7S', '7H', 'KD'];
        const played = hand.filter(c => matches(c, rank));
        return pic(`<div class="pic-card"><span class="pic-score best">${rankName(rank)}</span>${note('言う数字')}</div>${row(faces(hand, rank), '手札', 'tight')}${arrow}${row(backs(played.length), `${played.length}枚を裏向きで`)}${caption([`「${rankName(rank)}」の番に、${rankName(rank)}を${played.length}枚`, '1回に1〜4枚まで'])}`);
    },

    // うそ：持っていなくても、出して言い張る
    bluff: () => {
        const rank = 6;
        const hand = ['2C', '9D', 'KS'];
        const own = hand.some(c => matches(c, rank));
        return pic(`<div class="pic-card"><span class="pic-score best">${rankName(rank)}</span>${note('言う数字')}</div>${row(hand.map(c => cardHtml(c)), '手札', 'tight')}${mark(own, `${rankName(rank)}がない`)}${arrow}${row(backs(1), '「7です」')}${caption(['持っていなくても、裏向きで出せる', 'ばれなければ、手札が減る'])}`);
    },

    // ダウト：出したあと、ほかの全員が選ぶ
    doubt: () => pic(`${row(backs(2), '出されたカード')}${arrow}<div class="pic-card"><span class="pic-score worst">ダウト！</span>${note('先に言った人が有効')}</div><div class="pic-card"><span class="pic-score">しない</span>${note('全員なら次へ')}</div>${caption(['出されたあと、短い時間のうちに選ぶ', '時間がくると「しない」になる'])}`),

    // 結果：開いて、うそなら出した人、本当ならダウトした人が、場のカードを全部引き取る
    result: () => {
        const rank = 6;
        const lie = ['4S', '7H'];
        const truth = ['7S', '7D'];
        const isLie = !lie.every(c => matches(c, rank));
        const isTruth = truth.every(c => matches(c, rank));
        return pic(`${row(lie.map(c => cardHtml(c, { cls: matches(c, rank) ? '' : 'pic-ng' })), '開いた札')}${mark(!isLie, 'うそ')}<span class="pic-note">出した人が全部引き取る</span>`)
            + pic(`${row(truth.map(c => cardHtml(c)), '開いた札')}${mark(isTruth, '本当')}<span class="pic-note">ダウトした人が全部引き取る</span>`);
    },

    // ジョーカー：何の数字にもなる
    joker: () => pic(`${row([cardHtml(JOKER, { cls: 'pic-pick' })], 'ジョーカー')}${arrow}${['3', '7', 'K'].map(r => `<div class="pic-card">${backHtml()}${mark(matches(JOKER, 0), `「${r}」`)}</div>`).join('')}${caption(['何の数字を言われても、<b>本当</b>の札', '使うと、ダウトされにくい'])}`),

    // 勝ち：最後のカードに、ダウトを言われても本当なら勝ち
    win: () => pic(`${row(backs(1), '最後の1枚')}${arrow}<div class="pic-card"><span class="pic-score worst">ダウト！</span></div>${arrow}<div class="pic-card">${cardHtml('7S')}${mark(matches('7S', 6), '本当 → 勝ち')}</div>${caption(['最後の1枚が本当なら、ダウトされても勝ち', 'うそなら、場を引き取って続ける'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
