/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：end / values / trick / draw / marriage / swap / close / score
 */

import { cardHtml, backHtml, suitIcon } from './art.js';
import { GOAL, TARGETS, CARD_POINTS, trickWinner, marriagePoints, dealGain } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '', trump = null) => `<div class="pic-card">${cardHtml(c, { cls, trump })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const score = (value, text = '', best = false) => `<div class="pic-card"><span class="pic-score ${best ? 'best' : ''}">${value}</span>${note(text)}</div>`;
const suitChip = (suit, text = '') => `<div class="pic-card"><span class="pic-chip">${suitIcon(suit)}</span>${note(text)}</div>`;

const SCENES = {
    // 終わり：66点に先に着いた人がその配りに勝つ
    end: () => pic(`${score(GOAL, '先に着く', true)}${arrow}${score('+1〜3', 'ゲーム点')}${caption([`札の点が<b>${GOAL}点</b>になったら、その配りの勝ち`, `ゲーム点が<b>${TARGETS.join('・')}点</b>のどれか（選ぶ）に先に着いた人が優勝`])}`),

    // 札の点
    values: () => pic(`${['AS', 'TS', 'KS', 'QS', 'JS', '9S'].map(c => card(c, `${CARD_POINTS[c[0]]}点`)).join('')}${caption(['強い順に <b>A・10・K・Q・J・9</b>', '札の左下の小さな数が、その札の点'])}`),

    // トリック：同じスートなら高いほう、切り札が出ていれば切り札
    trick: () => {
        const win = (trick, trump) => trickWinner(trick, trump);
        const a = [{ seat: 0, card: '9S' }, { seat: 1, card: 'KS' }];
        const b = [{ seat: 0, card: 'AS' }, { seat: 1, card: '9H' }];
        return pic(`${a.map((t, i) => card(t.card, win(a, 'H') === t.seat ? '取る' : `${i + 1}枚目`, win(a, 'H') === t.seat ? 'pic-win' : '', 'H')).join('')}<span class="pic-gap"></span>${b.map((t, i) => card(t.card, win(b, 'H') === t.seat ? '取る' : `${i + 1}枚目`, win(b, 'H') === t.seat ? 'pic-win' : '', 'H')).join('')}${caption(['同じスートなら、強いほうが取る', 'ハートが切り札なら、切り札の 9 でも、ほかのスートの A に勝つ'])}`);
    },

    // 引く：山札があるあいだ、取った人が先に引く
    draw: () => pic(`<div class="pic-card"><span class="pic-row">${backHtml()}${cardHtml('KH', { trump: 'H' })}</span>${note('山札と、表向きの切り札')}</div>${arrow}${score('先に引く', '取った人', true)}${score('次を引く', '負けた人')}${caption(['トリックのあと、<b>取った人が先に</b>1枚引き、次に負けた人が引く', '山札の最後の1枚は、表向きの切り札'])}`),

    // マリッジ：K と Q を持って先に出すとき
    marriage: () => pic(`${card('KS', '先に出す', 'pic-win')}${card('QS')}${arrow}${score(`${marriagePoints('S', 'H')}点`, 'ふつうのスート', true)}${score(`${marriagePoints('H', 'H')}点`, '切り札のスート', true)}${caption(['同じスートの <b>K と Q</b> を持って、先に出すとき、<b>マリッジ</b>を宣言できる', 'ハートが切り札なら、ハートのマリッジは<b>40点</b>', 'すでに<b>トリックを1つ取って</b>いること'])}`),

    // 交換：切り札の9と、表向きの切り札
    swap: () => pic(`${card('9H', '手札の9', '', 'H')}<span class="pic-arrow" aria-hidden="true">⇄</span>${card('AH', '表向きの切り札', '', 'H')}${caption(['先に出す前に、<b>切り札の9</b>を、表向きの切り札と取り替えられる', '山札が3枚以上のときだけ'])}`),

    // 山札を閉じる：引かなくなり、決まりが厳しくなる
    close: () => pic(`<div class="pic-card"><span class="pic-row">${backHtml('pic-ng')}</span>${note('山札を閉じる')}</div>${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('QS', { trump: 'H' })}${cardHtml('AS', { trump: 'H' })}${cardHtml('9S', { cls: 'pic-ng', trump: 'H' })}</span>${ngMark('9は出せない')}</div>${caption(['閉じたあとは、もう引かない', '同じスートで<b>勝てる札</b>があれば、それを出す。なければ同じスート、それもなければ切り札', '閉じた人が66点に着けないと、相手に2点'])}`),

    // 勝ち点：相手の点で、1・2・3点
    score: () => pic(`${score(`${dealGain(40, 3)}点`, '相手が33点以上', true)}${score(`${dealGain(20, 3)}点`, '33点未満', true)}${score(`${dealGain(0, 0)}点`, 'トリックなし', true)}${caption(['66点に着いた人が、相手の点に応じて<b>1・2・3点</b>', '最後まで出して着かなければ、最後のトリックを取った人に1点'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
