/**
 * 遊び方の図：画面と同じ札（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 下1桁・手の名前・勝ち負け・ポイントは、ゲームの判定（evaluate・handName・childWins・multiplierOf）から出す
 *   場面：digit / roles / hit / natural / special / versus / points
 */

import { cardHtml, backHtml } from './art.js';
import { evaluate, handName, childWins, multiplierOf, signed } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const item = (body, text = '') => `<div class="pic-card">${body}${note(text)}</div>`;
const row = (cards, cls = '') => `<span class="pic-row">${cards.map(card => (card ? cardHtml(card, { cls }) : backHtml())).join('')}</span>`;
const sumText = (cards) => cards.map(c => parseInt(c, 10)).join('+');
const mark = (text, kind = 'ng') => `<span class="pic-mark ${kind}">${text}</span>`;

const SCENES = {
    // 下1桁：足して、下1桁が強さ
    digit: () => {
        const cards = ['7S', '5H'];
        const total = cards.reduce((sum, c) => sum + parseInt(c, 10), 0);
        const { digit } = evaluate(cards);
        return pic(`${item(row(cards), `${sumText(cards)} = ${total}`)}${arrow}${item(`<b class="pic-big">${digit}</b>`, '下1桁')}${caption(['足して、<b>下1桁</b>が強さ', `9 が最高。0 は${handName(['5S', '5H'])}`])}`);
    },

    // 親と子：自分の札だけ見える
    roles: () => pic(`${item(row([null, null]), '親（伏せたまま）')}${item(row(['9H', '4S']), 'あなた（子）')}${caption(['子は、<b>親とだけ</b>勝負する', '親は、ラウンドごとに席の順に回る', '自分の札は自分にだけ見える'])}`),

    // もう1枚：3枚まで
    hit: () => {
        const before = ['3S', '4H'];
        const after = [...before, '6D'];
        return pic(`${item(row(before), `${evaluate(before).digit}`)}${arrow}${item(row(after), `もう1枚 → ${handName(after)}`)}${caption(['<b>もう1枚</b>：引く（3枚まで）', '<b>勝負</b>：そこでやめる', '子が全員選んでから、親が選ぶ'])}`);
    },

    // 8・9・ピンゾロは、引けない
    natural: () => {
        const eight = ['3S', '5H'];
        const nine = ['4D', '5C'];
        return pic(`${item(row(eight), handName(eight))}${item(row(nine), handName(nine))}${caption([`最初の2枚が <b>8・9</b> のときは、そのまま勝負`, mark('もう1枚は引けない'), '3枚になったら、そこで終わり'])}`);
    },

    // ピンゾロとアラシ
    special: () => {
        const pinzoro = ['1S', '1H'];
        const arashi = ['4S', '4H', '4D'];
        return pic(`${item(row(pinzoro, 'pic-win'), `${handName(pinzoro)}（最初の2枚が 1・1）`)}${item(row(arashi, 'pic-win'), `${handName(arashi)}（3枚が同じ数字）`)}${caption(['強さ：<b>アラシ ＞ ピンゾロ ＞ 9 ＞ … ＞ 0</b>', 'ピンゾロは引けない'])}`);
    },

    // 子と親の勝ち負け（同じ強さは親の勝ち）
    versus: () => {
        const parent = ['4S', '3H'];
        const cases = [[['6D', '3C'], '子の勝ち'], [['5H', '2C'], '親の勝ち（同じ強さ）'], [['2D', '3C'], '親の勝ち']];
        return pic(`${item(row(parent), `親 ${handName(parent)}`)}<span class="pic-arrow" aria-hidden="true">vs</span>${cases.map(([cards, text]) => {
            const win = childWins(cards, parent);
            return item(row(cards, win ? 'pic-win' : ''), `${handName(cards)}：${text}`);
        }).join('')}${caption(['子が<b>強ければ</b>子の勝ち', '<b>同じ強さは親の勝ち</b>'])}`);
    },

    // ポイント：子の増減と倍率
    points: () => {
        const lines = [['ふつうに勝つ', multiplierOf(8)], ['ピンゾロで勝つ', multiplierOf(10)], ['アラシで勝つ', multiplierOf(11)]];
        return pic(`<div class="pic-stack">${lines.map(([name, times], i) => `<div class="pic-line"><b class="pic-rank ${i > 0 ? 'best' : ''}">${name}</b><span>${times}倍</span><b class="pic-gain">${signed(times)}</b></div>`).join('')}<div class="pic-line"><b class="pic-rank">負ける</b><span>相手の手の倍率</span><b class="pic-gain minus">${signed(-1)}〜</b></div></div>${caption(['子が勝つと、親は同じだけ減る', '親は、子全員との合計'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
