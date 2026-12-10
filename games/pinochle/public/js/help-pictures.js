/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：end / deal / rank / draw / meld / last / score と、役の得点表（[data-meld-table]）
 */

import { cardHtml, backHtml, suitIcon } from './art.js';
import { GOAL_LABELS, meldTable, legalCards, trickWinner } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const cards = (list, text = '', cls = '') => `<div class="pic-card"><span class="pic-row">${list.map(c => cardHtml(c, { cls })).join('')}</span>${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const score = (value, text = '', best = false) => `<div class="pic-card"><span class="pic-score ${best ? 'best' : ''}">${value}</span>${note(text)}</div>`;

const SCENES = {
    // 終わり：1000点か、決めた局数の合計
    end: () => pic(`${score('1000', '先取', true)}${score(GOAL_LABELS.h3, '合計の勝負')}${caption(['<b>1000点</b>を先に取る', 'または 1・3・5局の<b>合計が高いほう</b>'])}`),

    // 配り：12枚ずつ、1枚めくって切り札、残りは山札
    deal: () => pic(`${cards(['9S', 'KH', 'AD'], '12枚ずつ')}${arrow}${card('QH', 'めくった札', 'trump-card')}${arrow}<div class="pic-card"><span class="pic-chip">${suitIcon('H')}</span>${note('切り札')}</div><div class="pic-card">${backHtml()}${note('山札 24枚')}</div>${caption(['めくった札のスートが<b>切り札</b>', '札は山札の一番下に置く'])}`),

    // 強さの順
    rank: () => pic(`${['AS', 'TS', 'KS', 'QS', 'JS', '9S'].map((c, i) => card(c, i === 0 ? '強い' : i === 5 ? '弱い' : '')).join('')}${caption(['<b>A &gt; 10 &gt; K &gt; Q &gt; J &gt; 9</b>', '切り札は、ほかのスートに勝つ'])}`),

    // 山札があるあいだ：取った人が役→先に引く
    draw: () => pic(`${card('AS', '取る')}${arrow}<div class="pic-card"><span class="pic-chip ok">役</span>${note('宣言（1つ）')}</div>${arrow}<div class="pic-card">${backHtml()}${note('取った人が先に引く')}</div>${caption(['スートは合わせなくてよい', '取った人だけが役を出せる'])}`),

    // 役の例
    meld: () => pic(`${cards(['KS', 'QS'], 'マリッジ 20')}${cards(['KH', 'QH'], '切り札のマリッジ 40')}${cards(['QS', 'JD'], 'ピノクル 40')}${cards(['AH', 'TH', 'KH', 'QH', 'JH'], 'ラン 150（切り札がハート）')}${caption(['同じスートの <b>K と Q</b> がマリッジ', '<b>♠の Q と ♦の J</b> がピノクル'])}`),

    // 山札がなくなったら：マスト・フォロー
    last: () => {
        const trick = [{ seat: 0, card: 'QS' }];
        const hand = ['9S', 'KS', 'AD'];
        const ok = legalCards(hand, trick, 'H', true);
        const win = trickWinner([{ seat: 0, card: 'QS' }, { seat: 1, card: 'KS' }], 'H');
        return pic(`${card('QS', '相手が出した')}${arrow}<div class="pic-card"><span class="pic-row">${hand.map(c => cardHtml(c, { cls: ok.includes(c) ? (win === 1 && c === 'KS' ? 'pic-win' : '') : 'pic-ng' })).join('')}</span>${ngMark('9 は出せない')}</div>${caption(['スペードを持っているなら出す', '<b>勝てる K があれば、K を出す</b>', 'なければ切り札'])}`);
    },

    // 点札
    score: () => pic(`${['AS', 'TS', 'KS', 'QS', 'JS', '9S'].map(c => score({ A: 11, T: 10, K: 4, Q: 3, J: 2, 9: 0 }[c[0]], c[0] === 'T' ? '10' : c[0], c[0] === 'A')).join('')}${caption(['取った札の<b>点札</b>と、役の点', '最後のトリックを取ると <b>+10</b>'])}`)
};

// 役の得点表（切り札はハートとして書く）
function meldTableHtml() {
    const rows = meldTable('H').filter(m => m.kind !== 'marriage_C' && m.kind !== 'marriage_D').map(m => {
        const cardsOf = Object.entries(m.need).flatMap(([c, n]) => Array(n).fill(c));
        const mini = cardsOf.length <= 8 ? `<span class="mini">${cardsOf.map(c => cardHtml(c)).join('')}</span>` : '';
        const name = m.kind === 'marriage_S' ? 'マリッジ（切り札以外）' : m.name;
        return `<tr><td>${name}</td><td>${mini}</td><td class="pt">${m.points}</td></tr>`;
    }).join('');
    return `<table class="meld-table"><thead><tr><th>役</th><th>札（切り札は♥の例）</th><th>点</th></tr></thead><tbody>${rows}</tbody></table>`;
}

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
    root.querySelectorAll('[data-meld-table]').forEach(el => { el.innerHTML = meldTableHtml(); });
}
