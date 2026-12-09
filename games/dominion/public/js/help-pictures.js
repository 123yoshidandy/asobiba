/**
 * 遊び方の図：画面と同じサプライの札・カード・山札で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は ui-modal.js の showHelp の文字列（details の開け閉め）なので、pic(名前) が HTML の文字列を返し、節の中に直接入れる
 *   場面：start / action / buy / cleanup / types / end
 */

import { ALL_CARDS } from './card-data.js';
import { getCardArt, CARD_BACK } from './card-art.js';

const CARD = Object.fromEntries(Object.values(ALL_CARDS).map(card => [card.id, card]));
const TYPE_TEXT = { action: 'アクション', treasure: '財宝', victory: '勝利点', curse: '呪い' };
const typeClass = (card) => card.types.map(type => `${type}-card`).join(' ');

// ui-view.js の createSupplyCardHtml と同じ形（サプライの札）。count は右上の数、mark は札の上に重ねる印
const tile = (id, { count = '', cls = '', note = '', mark = '' } = {}) => {
    const card = CARD[id];
    return `<div class="pic-card"><div class="card supply-tile ${typeClass(card)} ${cls}">`
        + `<span class="card-cost">${card.cost}</span><span class="tile-art">${getCardArt(id)}</span>`
        + `<span class="card-title">${card.name}</span>${count !== '' ? `<span class="card-count">${count}</span>` : ''}${mark}</div>`
        + `${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
};

// ui-view.js の createCardHtml と同じ形（手札・場のカード）
const fullCard = (id, note = '', cls = '') => {
    const card = CARD[id];
    return `<div class="pic-card"><div class="card ${typeClass(card)} ${cls}">`
        + `<div class="card-head"><span class="card-cost">${card.cost}</span><span class="card-title">${card.name}</span></div>`
        + `<div class="card-art">${getCardArt(id)}</div>`
        + `<div class="card-type">${card.types.map(type => TYPE_TEXT[type] ?? type).join('・')}</div>`
        + `<div class="card-description">${card.description}</div></div>`
        + `${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
};

// ui-view.js の createPileHtml と同じ形（山札・捨て札）。faceId を渡すと表向き
const pile = (count, label, faceId = null) => {
    const face = faceId ? CARD[faceId] : null;
    const body = count === 0 ? '<div class="pile-card empty"></div>'
        : face ? `<div class="pile-card ${typeClass(face)} ${count > 1 ? 'piled' : ''}"><span class="pile-card-name">${face.name}</span><div class="card-art">${getCardArt(face.id)}</div><span class="stack-count">×${count}</span></div>`
            : `<div class="pile-card card-back ${count > 1 ? 'piled' : ''}">${CARD_BACK}<span class="stack-count">×${count}</span></div>`;
    return `<div class="pile"><div class="pile-slot">${body}</div><span class="pile-label">${label}</span></div>`;
};

const arrow = (text = '→') => `<span class="pic-arrow" aria-hidden="true">${text}</span>`;
const panel = (body, extra = '') => `<div class="pic-panel${extra ? ` ${extra}` : ''}" aria-hidden="true">${body}</div>`;
const row = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const coins = (n) => `<span class="card-cost pic-coin">${n}</span>`;
const ng = '<span class="pic-mark ng">✕</span>';

const SCENES = {
    // はじめのデッキ：銅貨7枚と屋敷3枚。毎ターン5枚引く
    start: () => row(`${panel(`${tile('copper', { count: '×7' })}${tile('estate', { count: '×3' })}${arrow()}${pile(5, '山札')}${pile(5, '手札', 'copper')}`)}${caption([
        `${CARD.copper.name}7枚と${CARD.estate.name}3枚の10枚から`,
        '毎ターン、山札から5枚を手札に引く'
    ])}`),

    // アクション：ふつうは1枚だけ。村でアクションが増えれば続けてプレイできる
    action: () => row(`${panel(`${fullCard('village')}${arrow()}${fullCard('smithy')}`)}${caption([
        'アクションは1ターンに1枚',
        `${CARD.village.name}のアクション +2 で、${CARD.smithy.name}も続けてプレイできる`
    ])}`),

    // 購入：財宝のコインを足して、そのコスト以下のカードを1枚買う
    buy: () => {
        const hand = ['copper', 'copper', 'copper', 'silver'];
        const total = hand.reduce((sum, id) => sum + CARD[id].value, 0);
        return row(`${panel(`<div class="pic-line">${hand.map(id => tile(id)).join('')}${arrow('=')}${coins(total)}</div>`
            + `<div class="pic-line">${tile('market', { cls: 'pic-pick' })}${tile('province', { cls: 'unaffordable', mark: ng })}</div>`, 'pic-col')}${caption([
            `${CARD.copper.name} ${CARD.copper.value}×3 ＋ ${CARD.silver.name} ${CARD.silver.value} ＝ ${total}コイン`,
            `コスト${total}以下の${CARD.market.name}は買える。${CARD.province.name}（${CARD.province.cost}）は ✕`
        ])}`);
    },

    // クリーンアップ：買ったカードは捨て札へ。山札がなくなったら捨て札を混ぜて山札にする
    cleanup: () => row(`${panel(`${pile(0, '山札')}${arrow('←')}${pile(12, '捨て札', 'market')}`)}${caption([
        '買ったカードと使ったカードは捨て札へ',
        '山札がなくなったら、捨て札を混ぜて山札に',
        '→ 買ったカードが手札に来る'
    ])}`),

    // カードの種類：財宝・勝利点・アクション・呪い
    types: () => row(`${panel(`${tile('copper', { note: '財宝' })}${tile('estate', { note: '勝利点' })}${tile('village', { note: 'アクション' })}${tile('curse', { note: '呪い' })}`)}${caption([
        `勝利点：${['estate', 'duchy', 'province'].map(id => `${CARD[id].name} ${CARD[id].points}`).join('・')}点`,
        `${CARD.curse.name}は ${CARD.curse.points}点`
    ])}`),

    // ゲームの終わり：属州の山が空になるか、サプライの山が3つ空になる
    end: () => row(`${panel(`${tile('province', { count: 0, cls: 'empty' })}<span class="pic-or">または</span>${['village', 'smithy', 'market'].map(id => tile(id, { count: 0, cls: 'empty' })).join('')}`)}${caption([
        `${CARD.province.name}の山が空`,
        'または、サプライの山が3つ空',
        '→ そのターンの終わりで終了'
    ])}`)
};

export const pic = (name) => SCENES[name]();
