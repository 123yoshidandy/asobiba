/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：faces / team / reveal / follow / strength / trump / joker / score
 */

import { cardHtml, suitIcon } from './art.js';
import { JOKER, trickWinner } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const seat = (name, cls = '', text = '') => `<div class="pic-card"><span class="pic-seat ${cls}">${name}</span>${note(text)}</div>`;

const TRUMP = 'H';

const SCENES = {
    // 点札は16枚。関係の2人が9枚以上取れば勝ち
    faces: () => pic(`<div class="pic-card"><span class="pic-row">${['TH', 'JH', 'QH', 'KH'].map(c => cardHtml(c)).join('')}</span>${note('点札：10・J・Q・K（4マークで16枚）')}</div>${caption(['関係の2人が取った点札が<b>9枚以上</b>なら、関係の勝ち', 'A・ジョーカーと、2〜9は数えない'])}`),

    // 関係：切り札のエースを持つ人と、ジョーカーを持つ人
    team: () => pic(`${card('AH', '切り札が♥なら ♥A を持つ人')}${card(JOKER, 'ジョーカーを持つ人')}${arrow}${seat('関係', 'kan', 'この2人')}${caption(['残りの3人は無関係', '関係の2人は、相手がだれかを知っている'])}`),

    // 札が出ると、関係がわかる
    reveal: () => pic(`${seat('？', 'unknown', '出す前')}${arrow}${card(JOKER, 'ジョーカーを出した')}${seat('関係', 'kan', 'とわかる')}${caption(['切り札のエースを出しても、同じ', '無関係の人は、自分が無関係だとだけわかる'])}`),

    // 出し方：最初のマークを持っていれば、それを出す
    follow: () => pic(`${card('7D', '最初のマーク')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('3D')}${cardHtml('KD')}${cardHtml('9S', { cls: 'pic-ng' })}</span><span class="pic-mark ng">✕ ダイヤがあるのに、スペード</span></div>${caption(['ダイヤがあるなら、ダイヤを出す', 'なければ何を出してもよい'])}`),

    // 札の強さ（切り札がハートのとき）
    strength: () => {
        const order = [JOKER, 'AH', 'KH', '3H', 'AD'];
        const names = ['ジョーカー', '切り札 A', '切り札 K', '切り札 3', '最初のマーク A'];
        return pic(`${order.map((c, i) => card(c, `${i + 1} ${names[i]}`)).join('')}${caption([`切り札が${suitIcon(TRUMP)}で、ダイヤで始まったとき`, '切り札は、どれも最初のマークの A より強い'])}`);
    },

    // 切り札で取る：最初のマークを持たないとき、切り札を出すと取れる
    trump: () => {
        const trick = [{ seat: 0, card: 'KD' }, { seat: 1, card: 'AD' }, { seat: 2, card: '3H' }, { seat: 3, card: '5D' }, { seat: 4, card: '2S' }];
        const win = trickWinner(trick, { trump: TRUMP });
        return pic(`${trick.map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? ' 取る' : ''}`, t.seat === win ? 'pic-win' : '')).join('')}${caption([`ダイヤで始まり、${suitIcon(TRUMP)}が切り札。ダイヤを持たない3番目が ♥3 を出すと、A より強い`])}`);
    },

    // ジョーカー：最初のトリックは始められない・9回目までに出す・始めるときは出させるマークを選ぶ
    joker: () => {
        const trick = [{ seat: 0, card: JOKER, suit: 'D' }, { seat: 1, card: '5D' }, { seat: 2, card: 'KD' }];
        const win = trickWinner(trick, { trump: TRUMP });
        return pic(`${trick.map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? ' 取る' : ''}`, t.seat === win ? 'pic-win' : '')).join('')}${caption([`ジョーカーで始めて、ダイヤを選ぶと、ほかの人はダイヤを出す`, '最初のトリックは始められず、9回目までに出す'])}`);
    },

    // 点：関係が勝ったとき
    score: () => pic(`${seat('関係', 'kan', '+3')}${seat('関係', 'kan', '+3')}${['無関係', '無関係', '無関係'].map(name => seat(name, '', '−2')).join('')}${caption(['関係が勝てば、関係 +3・無関係 −2（負ければ逆）', 'スコンクは2倍、逆スコンクは4倍（負けた分）'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic]?.() ?? ''; });
}
