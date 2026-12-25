/**
 * 遊び方の図：画面と同じサイコロ（dieHtml）・カップ（cupHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：dice / bid / ng / true / false / spot / wild / lose
 * 数える場面は、ゲームの counts() で当たりを出す（ルールが変わっても図が追いつく）
 */

import { dieHtml, cupHtml, PLAYER_COLORS } from './art.js';
import { DICE_EACH, counts } from './game.js';

const ME = PLAYER_COLORS[0];
const B = PLAYER_COLORS[1];
const C = PLAYER_COLORS[2];

// 目 face に当たるサイコロは光らせる（ワイルドの1は別の色）
const dice = (list, face = null, wild = false) => `<span class="pic-dice">${list.map(d => {
    const hit = face !== null && counts(d, face, wild);
    return dieHtml(d, { cls: `${face === null ? '' : hit ? 'hit' : 'miss'} ${hit && wild && d === 1 && face !== 1 ? 'wildhit' : ''}` });
}).join('')}</span>`;
const backs = (n, color) => `<span class="pic-dice">${Array.from({ length: n }, () => dieHtml(null, { color })).join('')}</span>`;
const bid = (count, face, color, note = '', cls = '') => `<div class="pic-card"><span class="bid-chip ${cls}" style="--pc:${color}"><b>${count}</b><i>×</i>${dieHtml(face, { cls: 'tiny' })}</span>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const person = (color, name, inner) => `<div class="pic-card"><span class="pic-who" style="--pc:${color}">${name}</span>${inner}</div>`;
const arrow = (mark = '→') => `<span class="pic-arrow" aria-hidden="true">${mark}</span>`;
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

// 数えた結果の場面：宣言 {count, face}、各自のサイコロ
function countScene({ count, face, wild, hands, loser }) {
    const total = hands.reduce((s, h) => s + h.dice.filter(d => counts(d, face, wild)).length, 0);
    const ok = total >= count;
    const people = hands.map(h => person(h.color, h.name, dice(h.dice, face, wild))).join('');
    return pic(`${bid(count, face, hands[0].color, '宣言')}${arrow()}${people}${arrow('＝')}<span class="pic-tally ${ok ? 'ok' : 'ng'}">${total}個</span>
        ${caption([ok ? `${count}個以上あるので、宣言は<b>本当</b>` : `${count}個に足りないので、宣言は<b>ウソ</b>`, `<b>${loser}</b>がサイコロを1個失う`])}`);
}

const SCENES = {
    // はじめに：サイコロはカップの中。自分のだけが見える
    dice: () => pic(`${person(B, 'ほかの人', `<span class="pic-cups">${cupHtml(B)}${cupHtml(C)}</span>`)}${person(ME, 'あなた', dice([2, 3, 3, 5, 6]))}${caption(['ほかの人のサイコロは見えない', '自分のサイコロだけ見える'])}`),

    // 宣言：個数を増やすか、同じ個数で大きい目
    bid: () => pic(`${bid(3, 4, ME, 'あなた')}${arrow()}${bid(3, 5, B, '同じ個数で大きい目')}${arrow()}${bid(4, 2, C, '個数を増やす')}${caption(['前の宣言より<b>個数が多い</b>か、<b>同じ個数で大きい目</b>に上げる'])}`),

    // 上げられない宣言
    ng: () => pic(`${bid(3, 4, ME, '前の宣言')}${arrow()}${bid(3, 3, B, '', 'off')}<span class="pic-mark ng">✕ 小さい目</span>${bid(2, 6, C, '', 'off')}<span class="pic-mark ng">✕ 個数が少ない</span>${caption(['前の宣言より小さい宣言はできない', '上げられなければ「ウソだ！」と疑う'])}`),

    // 疑う：宣言が本当（疑った人が失う）。1はワイルド
    true: () => countScene({ count: 4, face: 4, wild: true, hands: [{ color: ME, name: '宣言した人', dice: [1, 4, 4] }, { color: B, name: '疑った人', dice: [2, 4, 6] }], loser: '疑った人' }),

    // 疑う：宣言がウソ（宣言した人が失う）
    false: () => countScene({ count: 5, face: 3, wild: true, hands: [{ color: ME, name: '宣言した人', dice: [3, 3, 5] }, { color: B, name: '疑った人', dice: [1, 2, 6] }], loser: '宣言した人' }),

    // ぴったり：ちょうどならサイコロが1個戻り、違えば1個失う
    spot: () => {
        const hands = [[2, 5, 5], [1, 3, 6]];
        const total = hands.flat().filter(d => counts(d, 5, true)).length;
        return pic(`${bid(total, 5, ME, '宣言')}${arrow()}${person(ME, '宣言した人', dice(hands[0], 5, true))}${person(B, '指摘した人', dice(hands[1], 5, true))}${arrow('＝')}<span class="pic-tally ok">${total}個</span>
            ${caption([`ちょうど${total}個なので、指摘した人のサイコロが<b>1個戻る</b>`, `${total - 1}個や${total + 1}個なら、指摘した人が<b>1個失う</b>`])}`);
    },

    // ワイルド：1は、どの目としても数える。1の宣言は、1だけ
    wild: () => pic(`${person(ME, '4を数える', dice([1, 2, 4, 4, 6], 4, true))}${person(B, '1を数える', dice([1, 2, 4, 1, 6], 1, true))}${caption(['4の宣言では、<b>1も4として</b>数える', '1の宣言では、<b>1だけ</b>を数える'])}`),

    // サイコロを失う：5個から減っていき、0個で脱落
    lose: () => pic(`${person(ME, '5個', backs(DICE_EACH, ME))}${arrow()}${person(ME, '4個', backs(DICE_EACH - 1, ME))}${arrow('…')}<span class="pic-mark ng">0個 脱落</span>${caption(['サイコロを失った人から、次のラウンドを始める', '最後の1人になれば勝ち'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
