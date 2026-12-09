/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * （1点と13点の小さな絵は、ui.js の renderHelpPictures が #help-points に入れる）
 *   場面：end / pass / follow / trick / first / broken / shoot
 */

import { cardHtml } from './art.js';
import { QUEEN, END_SCORE, PASS_COUNT, DECK, pointsOf, trickWinner } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngNote = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const ngCard = (c, text) => `<div class="pic-card">${cardHtml(c, { cls: 'pic-ng' })}${ngNote(text)}</div>`;

const SCENES = {
    // 終わり：だれかが100点に達したら終わり。失点が一番少ない人の勝ち
    end: () => {
        const scores = [END_SCORE, 54, 62, 31];
        const best = Math.min(...scores);
        return pic(`${scores.map(s => `<div class="pic-card"><span class="pic-score ${s === best ? 'best' : ''}">${s}</span>${note(s === best ? '勝ち' : s >= END_SCORE ? '終わり' : '')}</div>`).join('')}${caption([`だれかが<b>${END_SCORE}点</b>に達したら終わり`, '失点が一番少ない人の勝ち'])}`);
    },

    // 渡す：3枚を選んで渡す。ラウンドごとに左 → 右 → 向かい → 渡さない
    pass: () => pic(`<div class="pic-card"><span class="pic-row">${['KS', '9D', 'AC'].map(c => cardHtml(c)).join('')}</span>${note(`${PASS_COUNT}枚を選ぶ`)}</div>${arrow}<div class="pic-card"><span class="pic-turns"><b>1</b>左 <b>2</b>右 <b>3</b>向かい <b>4</b>渡さない</span>${note('ラウンドごとに')}</div>${caption(['この順にくり返す'])}`),

    // 出す：最初のスートを持っていれば、それを出す
    follow: () => pic(`${card('7C', '最初のスート')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('3C')}${cardHtml('9C')}${cardHtml('KH', { cls: 'pic-ng' })}</span><span class="pic-mark ng">✕ ハートは出せない</span></div>${caption(['クラブがあるなら、クラブを出す', 'なければ何を出してもよい'])}`),

    // トリック：最初のスートの一番高い札を出した人が4枚を取る
    trick: () => {
        const trick = [{ seat: 0, card: '7C' }, { seat: 1, card: 'JC' }, { seat: 2, card: '3C' }, { seat: 3, card: '5H' }];
        const win = trickWinner(trick);
        const taken = trick.reduce((s, t) => s + pointsOf(t.card), 0);
        return pic(`${trick.map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? ' 取る' : ''}`, t.seat === win ? 'pic-win' : '')).join('')}${caption([`クラブで始まったので、クラブで一番高い J が4枚を取る（A が最強）`, `ハート1枚が入っているので、${taken}点`])}`);
    },

    // 最初のトリック：ハートとスペードのクイーンは出せない
    first: () => pic(`${card('2C', '最初はクラブの2')}${arrow}${ngCard(QUEEN, '出せない')}${ngCard('7H', '出せない')}${caption(['最初のトリックでは、失点の札は出せない'])}`),

    // ハートで始める：ハートが一度出されるまでは始められない
    broken: () => pic(`${ngCard('7H', 'ハートで始める')}${caption(['ハートが一度出されるまでは、ハートで始められない'])}`),

    // シュート・ザ・ムーン：失点の札を1人で全部取る
    shoot: () => {
        const total = DECK.reduce((s, c) => s + pointsOf(c), 0);
        return pic(`${card('AH', 'ハート13枚')}<span class="pic-arrow" aria-hidden="true">＋</span>${card(QUEEN, '13点')}${arrow}<div class="pic-card"><span class="pic-score best">0</span>${note('取った人')}</div><div class="pic-card"><span class="pic-score">${total}</span>${note('ほかの人')}</div>${caption([`${total}点ぶんを1人で全部取ったら、その人は0点、ほかの全員が${total}点`])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
