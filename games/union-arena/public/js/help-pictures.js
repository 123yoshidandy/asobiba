// 遊び方の図と、カードの一覧。画面と同じ札（art.js）で描き、一覧はカードのデータから作る
import { CARDS, DECKS } from './cards/index.js';
import { cardHtml, cardLines, cardStats, escapeHtml } from './art.js';
import { loadArt } from './card-art.js';

// 図の説明に使う、どのカードでもない見本の札
const SAMPLE = { type: 'character', name: '見本のキャラ', color: 'blue', need: 2, ap: 1, energy: 1, bp: 3000, trigger: 'draw' };
const OTHER = { type: 'character', name: '相手の見本', color: 'red', need: 1, ap: 1, energy: 1, bp: 2500 };
const note = (text) => `<span class="pic-note">${text}</span>`;

const SCENES = {
    card: () => `${cardHtml(SAMPLE)}${note('大きい数が BP<br>要2＝必要エナジー2<br>発1＝発生エナジー1<br>右下の字はトリガー')}`,
    lines: () => `<span class="pic-lane"><b>フロントライン</b>アタックとブロック</span>${note('↑ 移動')}<span class="pic-lane"><b>エナジーライン</b>エナジーを出す</span>`,
    battle: () => `${cardHtml(SAMPLE)}${note('3000 ≧ 2500<br>→ ブロックした側が退場')}${cardHtml(OTHER)}`
};

const deckList = (deck) => {
    const counts = new Map();
    for (const id of deck.cards) counts.set(id, (counts.get(id) ?? 0) + 1);
    return `<details><summary>${escapeHtml(deck.name)}<span class="deck-count">（${deck.cards.length}枚）</span></summary><ul class="pile-list">${[...counts].map(([id, count]) => {
        const data = CARDS[id];
        return `<li><span class="art-slot" data-art-slot="${escapeHtml(id)}">${cardHtml(data)}</span><span class="p-text"><b>${escapeHtml(data.name)}</b> ×${count}<br>${escapeHtml(id)}・${escapeHtml(cardStats(data))}<br>${escapeHtml(cardLines(data).join('／') || '効果なし')}</span></li>`;
    }).join('')}</ul></details>`;
};

// デッキの一覧を開いたら、そのデッキの絵を読んで、読めた札から差し替える
function showDeckArt(details) {
    const slots = [...details.querySelectorAll('[data-art-slot]')];
    const paint = (id) => slots.filter((slot) => slot.dataset.artSlot === id).forEach((slot) => { slot.innerHTML = cardHtml(CARDS[id], { id }); });
    const ids = slots.map((slot) => slot.dataset.artSlot);
    ids.forEach(paint);
    loadArt(ids, { onLoad: paint });
}

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach((el) => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
    root.querySelectorAll('[data-decks]').forEach((el) => {
        el.innerHTML = DECKS.map(deckList).join('') || '<p class="muted">カードは準備中です。</p>';
        el.querySelectorAll('details').forEach((details) => details.addEventListener('toggle', () => { if (details.open) showDeckArt(details); }));
    });
}
