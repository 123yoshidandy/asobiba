/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：end / deal / follow / trick / ruff / german / score
 */

import { cardHtml, backHtml, suitIcon } from './art.js';
import { TARGETS, HAND_SIZE, trickWinner, handScore } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const score = (value, text = '', best = false) => `<div class="pic-card"><span class="pic-score ${best ? 'best' : ''}">${value}</span>${note(text)}</div>`;

const SCENES = {
    // 終わり：先に目標の点に着いた組の勝ち
    end: () => pic(`${score(TARGETS[0], '味方', true)}${score(TARGETS[0] - 2, '相手')}${caption(['向かい合う2人が組', '先に目標の点に着いた組の勝ち'])}`),

    // 配り：親の最後の札を見せる。そのスートが切り札
    deal: () => pic(`<div class="pic-card"><span class="pic-row">${backHtml()}${backHtml()}${backHtml()}</span>${note(`ほかの札（${HAND_SIZE}枚ずつ）`)}</div>${arrow}${card('QH', '親の最後の札', 'trump-card')}${arrow}<div class="pic-card"><span class="pic-chip">${suitIcon('H')}</span>${note('切り札')}</div>${caption(['最後の札を表向きにして、<b>そのスートが切り札</b>'])}`),

    // 出す：最初のスートを持っていれば、それを出す
    follow: () => pic(`${card('9S', '最初のスート')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('TS')}${cardHtml('KS')}${cardHtml('AD', { cls: 'pic-ng' })}</span>${ngMark('ダイヤは出せない')}</div>${caption(['スペードがあるなら、スペードを出す', 'なければ何を出してもよい'])}`),

    // トリック：切り札がなければ、最初のスートで一番高い札が取る
    trick: () => {
        const trick = [{ seat: 0, card: '9S' }, { seat: 1, card: 'KS' }, { seat: 2, card: '3S' }, { seat: 3, card: 'AD' }];
        const win = trickWinner(trick, 'H');
        return pic(`${trick.map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? ' 取る' : ''}`, t.seat === win ? 'pic-win' : '')).join('')}${caption(['切り札のハートが出ていないので、最初のスペードで一番高い <b>K</b> が取る', 'ダイヤの A は、スートが違うので勝てない'])}`);
    },

    // ラフ：スートを持っていない人が切り札を出して取る
    ruff: () => {
        const trick = [{ seat: 0, card: 'AS' }, { seat: 1, card: 'KS' }, { seat: 2, card: '2H' }, { seat: 3, card: '5S' }];
        const win = trickWinner(trick, 'H');
        return pic(`${trick.map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? ' 取る' : ''}`, t.seat === win ? 'pic-win' : '')).join('')}${caption(['ハートが切り札なら、スペードを持っていない人が出した<b>切り札の 2</b> が、スペードの A にも勝つ'])}`);
    },

    // 2人（ジャーマンホイスト）：表向きの札を取り合い、負けた人は伏せた札を引く
    german: () => pic(`${card('KD', '表向き')}<div class="pic-card"><span class="pic-row">${backHtml()}</span>${note('次の札')}</div>${arrow}${card('KD', '勝った人', 'pic-win')}<div class="pic-card"><span class="pic-row">${backHtml()}</span>${note('負けた人')}</div>${caption(['前半は<b>勝つと表向きの札</b>、負けると伏せた札', '山がなくなったら、後半の13回で勝負'])}`),

    // 得点：6トリックを超えた分
    score: () => {
        const rows = [7, 8, 10, 13].map(tricks => score(`${handScore([tricks, HAND_SIZE - tricks]).points}点`, `${tricks}トリック`, true)).join('');
        return pic(`${rows}${score('0点', '6トリック以下')}${caption(['<b>6トリックを超えた分</b>だけ点になる', '取った数が多いほど、大きく伸びる'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
