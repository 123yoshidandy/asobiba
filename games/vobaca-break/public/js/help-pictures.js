/**
 * 遊び方の図：画面と同じ札（art.js）で、小さな場面を描く。数は、カードの表から計算する
 * カードの一覧（data-deck）も、同じ表から作る
 */

import { CARDS, DECKS, POINT, codeOf, skillTextOf } from './cards.js';
import { cardHtml } from './art.js';

const [hinata, kageyama, sawamura, sugawara, azumane] = ['001', '002', '008', '009', '010'].map(n => codeOf(`HV-D01-${n}`));
const [kuroo, inuoka] = ['002', '008'].map(n => codeOf(`HV-D02-${n}`));
const note = (text) => `<span class="pic-note">${text}</span>`;
const point = (area, code) => POINT[area][code];

const SCENES = {
    card: () => `${cardHtml(sawamura, { focus: 'receive' })}${note(`レシーブで使うと${point('receive', sawamura)}、サーブで使うと${point('serve', sawamura)}`)}`,
    rally: () => `${cardHtml(sawamura, { focus: 'receive' })}${note('→')}${cardHtml(sugawara, { focus: 'toss' })}${note('→')}${cardHtml(azumane, { focus: 'attack' })}
        ${note(`トス${point('toss', sugawara)}＋アタック${point('attack', azumane)}＝オフェンス${point('toss', sugawara) + point('attack', azumane)}`)}`,
    block: () => `${cardHtml(kuroo, { focus: 'block', order: 'センター' })}${cardHtml(inuoka, { focus: 'block', order: 'サイド' })}${note(`ブロック${point('block', kuroo)}＋${point('block', inuoka)}＝${point('block', kuroo) + point('block', inuoka)}`)}`,
    guts: () => `${cardHtml(kageyama, { focus: 'toss' })}${note(`下に2枚あれば、2枚払ってトス${point('toss', kageyama)}→${point('toss', kageyama) + CARDS[kageyama].skill.plus}`)}${cardHtml(hinata, { focus: 'attack' })}${note(`同じく2枚払ってアタック${point('attack', hinata)}→${point('attack', hinata) + CARDS[hinata].skill.plus}`)}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
    root.querySelectorAll('[data-deck]').forEach(el => {
        const { from, size } = DECKS[el.dataset.deck];
        el.innerHTML = `<ul class="pile-list">${CARDS.slice(from, from + size).map(c => `<li><span class="p-card">${cardHtml(c.code)}</span><span class="p-text"><b>${c.name}</b>（${c.count}枚）${skillTextOf(c.code) || 'スキルなし'}</span></li>`).join('')}</ul>`;
    });
}
