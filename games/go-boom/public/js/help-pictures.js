/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * （1点・7点・10点の小さな絵は、ui.js の renderHelpPictures が #help-points に入れる）
 *   場面：end / deal / follow / draw / trick / score
 */

import { cardHtml, backHtml } from './art.js';
import { HAND_SIZE, TARGETS, DEFAULT_TARGET, pointsOf, trickWinner } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngNote = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const ngCard = (c, text) => `<div class="pic-card">${cardHtml(c, { cls: 'pic-ng' })}${ngNote(text)}</div>`;
const score = (value, text, best = false) => `<div class="pic-card"><span class="pic-score ${best ? 'best' : ''}">${value}</span>${note(text)}</div>`;

const SCENES = {
    // 終わり：だれかが目標の点数に達したら終わり。失点が一番少ない人の勝ち
    end: () => {
        const scores = [DEFAULT_TARGET + 6, 54, 62, 31];
        const best = Math.min(...scores);
        return pic(`${scores.map(s => score(s, s === best ? '勝ち' : s >= DEFAULT_TARGET ? '目標に達した' : '', s === best)).join('')}${caption([`だれかが目標の点数（${TARGETS.join('・')}点から選びます）に達したら終わり`, '失点が一番少ない人の勝ち'])}`);
    },

    // はじめ：7枚ずつ配り、残りは山札。最初の人が好きな札を1枚出す
    deal: () => pic(`<div class="pic-card"><span class="pic-row">${['KS', '9D', 'AC', '4H', '4S', 'QD', '7C'].map(c => cardHtml(c)).join('')}</span>${note(`${HAND_SIZE}枚ずつ`)}</div><div class="pic-card">${backHtml()}${note('山札')}</div>${arrow}${card('7C', '最初の人が出す')}${caption(['最初の人は、好きな札を1枚出す'])}`),

    // 出す：最初の札と同じスートか同じ数字
    follow: () => pic(`${card('7C', '最初の札')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('3C')}${cardHtml('7H')}${cardHtml('KD', { cls: 'pic-ng' })}</span><span class="pic-mark ng">✕ KD は出せない</span></div>${caption(['同じスート（クラブ）か、同じ数字（7）の札を出す'])}`),

    // 引く：出せる札がなければ、出せる札が来るまで引く
    draw: () => pic(`${card('9S', '最初の札')}${arrow}<div class="pic-card"><span class="pic-row">${['2C', '5H', 'KD'].map(c => cardHtml(c, { cls: 'pic-ng' })).join('')}</span>${ngNote('出せる札がない')}</div>${arrow}<div class="pic-card">${backHtml()}${note('山札から引く')}</div>${arrow}${card('4S', '出せる札が来たら出す')}${caption(['出せる札が来るまで、1枚ずつ引く', '山札がなくなったらパス'])}`),

    // トリック：最初の札と同じスートで一番高い札を出した人が取る
    trick: () => {
        const trick = [{ seat: 0, card: '7C' }, { seat: 1, card: '9C' }, { seat: 2, card: '7H' }, { seat: 3, card: 'JC' }];
        const win = trickWinner(trick);
        return pic(`${trick.map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? ' 取る' : ''}`, t.seat === win ? 'pic-win' : '')).join('')}${caption(['クラブで始まったので、クラブで一番高い J を出した人が取る（A が最強）', '7 のハートは出せるが、スートが違うので取れない', '取った人が、次を始める'])}`);
    },

    // ラウンドの終わり：残りの札の点数が失点になる
    score: () => {
        const left = ['KD', '5C', 'AS'];
        const total = left.reduce((s, c) => s + pointsOf(c), 0);
        return pic(`${score(0, '手札なし（あがり）', true)}<div class="pic-card"><span class="pic-row">${left.map(c => cardHtml(c)).join('')}</span>${note(`${left.map(c => pointsOf(c)).join(' + ')} = ${total}点`)}</div>${caption(['先に手札をなくした人は0点', `ほかの人は、残りの札の点数が失点になる（A は1点、J・Q・K は10点）`])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
