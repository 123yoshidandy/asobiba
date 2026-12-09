/**
 * 遊び方の図：画面と同じカード（cardHtml）と画家の印（artistMark）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：play / double / fixed / fifth / rank / sell
 */

import { cardHtml, artistMark, typeIcon } from './art.js';
import { ARTISTS, CARDS, TYPES, END_COUNT, PLACE_VALUES } from './cards.js';
import { ranking, paintingValues, addTokens } from './market.js';

const cardOf = (artist, type, nth = 0) => CARDS.filter(c => c.artist === artist && c.type === type)[nth].id;
const card = (id, note = '', extra = '') => `<div class="pic-card${extra ? ` ${extra}` : ''}">${cardHtml(id)}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const money = (n) => `<span class="pic-money">${n}</span>`;
const icon = (type) => `<span class="pic-type">${typeIcon(type)}</span>`;
const name = (a) => `${artistMark(a, 14)}${ARTISTS[a].short}`;

// 回の終わりの例：画家ごとのその回の枚数
const COUNTS = [END_COUNT, 3, 3, 2, 1];
const RANK = ranking(COUNTS);
// 絵を売る例：1回目と2回目の順位
const TOKENS = addTokens(addTokens([[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]], 1, [3, 0, 1]), 2, [3, 1, 2]);
const VALUES = paintingValues(TOKENS, [3, 1, 2]);

const SCENES = {
    // 手番：買った人が払う先
    play: () => row(`${card(cardOf(3, 'open'), '出す')}${arrow}<div class="pic-lines">
        <div>ほかの人が買う ${arrow} 出した人へ払う</div>
        <div>自分で買う ${arrow} 銀行へ払う</div>
        <div>値が付かない ${arrow} 無料でもらう</div>
    </div>`),

    // ダブル：同じ画家のカードを足して2枚まとめて
    double: () => row(`${card(cardOf(1, 'double'), 'ダブル')}<span class="pic-arrow" aria-hidden="true">＋</span>${card(cardOf(1, 'sealed'), '足す', 'pic-hot')}${caption([
        `同じ画家の${icon('sealed')}${TYPES.sealed.name}を足し、`,
        '2枚まとめて入札で競る'
    ])}`),

    // 指値：出した人が値を決める
    fixed: () => row(`${card(cardOf(4, 'fixed'), '指値')}${caption([
        `出した人が ${money(25)} と決める`,
        '左から順に「買う」か「断る」',
        '全員断ったら、出した人が買う'
    ])}`),

    // 5枚目が出たら回の終わり。5枚目は競らない
    fifth: () => row(`<div class="pic-fan">${[0, 1, 2, 3].map(i => card(CARDS.filter(c => c.artist === 0)[i].id)).join('')}${card(CARDS.filter(c => c.artist === 0)[4].id, '', 'pic-hot')}</div>${caption([
        `同じ画家の<b>${END_COUNT}枚目</b>が出たら、回の終わり`,
        `${END_COUNT}枚目は競らない`
    ])}`),

    // 回の順位：枚数の多い3人に 30・20・10
    rank: () => row(`<div class="pic-rank">${COUNTS.map((n, a) => {
        const place = RANK.indexOf(a);
        return `<div class="pic-rank-row${place < 0 ? ' out' : ''}"><span class="pic-rank-name">${name(a)}</span><span class="pic-bar">${'<i></i>'.repeat(n)}</span><span class="pic-rank-n">${n}枚</span>${place >= 0 ? money(PLACE_VALUES[place]) : '<span class="pic-note">なし</span>'}</div>`;
    }).join('')}</div>${caption([
        `${ARTISTS[1].short}と${ARTISTS[2].short}は同じ3枚。左の${ARTISTS[1].short}が上`
    ])}`),

    // 絵を売る：3位までの画家だけ、これまでの合計
    sell: () => row(`<div class="pic-rank">${[3, 0].map(a => `<div class="pic-rank-row${VALUES[a] ? '' : ' out'}"><span class="pic-rank-name">${name(a)}</span><span class="pic-sum">${TOKENS.map(r => r[a]).join(' + ')}</span>${arrow}${money(VALUES[a])}</div>`).join('')}</div>${caption([
        `2回目も3位までの${ARTISTS[3].short}は、${TOKENS.map(r => r[3]).join('+')} = ${VALUES[3]} で1枚売れる`,
        `入らなかった${ARTISTS[0].short}は 0`
    ])}`)
};

export const pic = (name) => SCENES[name]();
