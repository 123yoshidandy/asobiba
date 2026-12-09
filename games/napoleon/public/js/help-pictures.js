/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：faces / bid / adjutant / follow / strength / trump / score / killer / same2
 */

import { cardHtml, suitIcon } from './art.js';
import { JOKER, trickWinner, mightyOf, rightJackOf, leftJackOf, SUIT_NAMES } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngCard = (c, text) => `<div class="pic-card">${cardHtml(c, { cls: 'pic-ng' })}<span class="pic-mark ng">✕ ${text}</span></div>`;
const bid = (count, suit, text = '', cls = '') => `<div class="pic-card"><span class="pic-bid ${cls}">${count}${suit === 'N' ? '<small>切り札なし</small>' : suitIcon(suit)}</span>${note(text)}</div>`;
const seat = (name, cls = '', text = '') => `<div class="pic-card"><span class="pic-seat ${cls}">${name}</span>${note(text)}</div>`;

const TRUMP = 'H';

const SCENES = {
    // 絵札は20枚。ナポレオン側が宣言した枚数以上取れば勝ち
    faces: () => pic(`<div class="pic-card"><span class="pic-row">${['TH', 'JH', 'QH', 'KH', 'AH'].map(c => cardHtml(c)).join('')}</span>${note('絵札：10・J・Q・K・A（4マークで20枚）')}</div>${caption(['ナポレオンと副官が取った絵札が<b>宣言した枚数以上</b>なら勝ち', 'ジョーカーと、2〜9は数えない'])}`),

    // 宣言：枚数とマーク。前より強くする
    bid: () => pic(`${bid(14, 'H', '今の宣言')}${arrow}${bid(15, 'H', '枚数を増やす', 'up')}${bid(14, 'N', '同じ枚数で切り札なし', 'up')}${caption(['宣言は <b>13〜20枚</b>', 'パスしたら、その回はもう宣言できない'])}`),

    // 副官：札を指名する。持っている人が副官で、その札が出るまでわからない
    adjutant: () => pic(`${seat('ナポレオン', 'nap', '札を指名')}${card('AH', '♥A を持つ人')}${arrow}${seat('？', 'unknown', '出るまで、ほかの人にはわからない')}${caption(['副官は、ナポレオンの味方', '自分で持っている札なら、ひとり'])}`),

    // 出し方：最初のマークを持っていれば、それを出す。ジョーカーはいつでも
    follow: () => pic(`${card('7D', '最初のマーク')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('3D')}${cardHtml('KD')}${cardHtml('9S', { cls: 'pic-ng' })}</span><span class="pic-mark ng">✕ ダイヤがあるのに、スペード</span></div>${card(JOKER, 'ジョーカーはいつでも')}${caption(['ダイヤがあるなら、ダイヤを出す', 'なければ何を出してもよい'])}`),

    // 札の強さ（切り札がハートのとき）
    strength: () => {
        const order = [mightyOf(TRUMP), rightJackOf(TRUMP), leftJackOf(TRUMP), JOKER, 'KH'];
        const names = ['マイティ', '正ジャック', '裏ジャック', 'ジョーカー', '切り札'];
        return pic(`${order.map((c, i) => card(c, `${i + 1} ${names[i]}`)).join('')}${caption([`切り札が${suitIcon(TRUMP)}のとき`, 'マイティは、スペードのA。切り札がスペードなら、ハートのA'])}`);
    },

    // 切り札で取る：最初のマークを持たないとき、切り札を出すと取れる
    trump: () => {
        const trick = [{ seat: 0, card: 'KD' }, { seat: 1, card: 'AD' }, { seat: 2, card: '3H' }, { seat: 3, card: '5D' }, { seat: 4, card: '2C' }];
        const win = trickWinner(trick, { trump: TRUMP });
        return pic(`${trick.map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? ' 取る' : ''}`, t.seat === win ? 'pic-win' : '')).join('')}${caption([`ダイヤで始まり、${suitIcon(TRUMP)}が切り札。ダイヤを持たない3番目が ♥3 を出すと、A より強い`])}`);
    },

    // 点：副官がいるときの配り方（14枚取って勝ち：単位は 14−12＝2）
    score: () => pic(`${seat('ナポレオン', 'nap', '+4')}${seat('副官', 'adj', '+2')}${['守る', '守る', '守る'].map(name => seat(name, '', '−2')).join('')}${caption(['14枚を取って勝つと、1単位は2点', 'ナポレオン 2単位・副官 1単位・守る人 1単位ずつ'])}`),

    // ジョーカー殺し（切り札がハートのとき）
    killer: () => {
        const trick = [{ seat: 0, card: JOKER, suit: 'D' }, { seat: 1, card: '5D' }, { seat: 2, card: '3S' }];
        const win = trickWinner(trick, { trump: TRUMP, rules: { jokerKiller: true } });
        return pic(`${trick.map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? ' 取る' : ''}`, t.seat === win ? 'pic-win' : '')).join('')}${caption([`ジョーカーには、<b>${SUIT_NAMES.S}の3</b>が勝つ`])}`);
    },

    // セイムツー
    same2: () => {
        const trick = [{ seat: 0, card: '7D' }, { seat: 1, card: 'KD' }, { seat: 2, card: '7C' }, { seat: 3, card: '2D' }];
        const win = trickWinner(trick, { trump: TRUMP, rules: { same2: true } });
        return pic(`${trick.map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? ' 取る' : ''}`, t.seat === win ? 'pic-win' : '')).join('')}${caption(['7が2枚出たので、<b>あとから出した 7</b> が勝つ'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic]?.() ?? ''; });
}
