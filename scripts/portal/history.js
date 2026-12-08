// 入口のページの「記録」のダイアログの「履歴」タブ（表示の中身は history-view.js。ダイアログとタブは build-site.mjs が HTML に書き出す）
// 「成績」タブは stats.js の「自分の記録」。「履歴」を押すと、月の一覧 → 日の一覧 → その日の1回ずつ、と掘り下げる
import { currentUser, resolveStatsUrl } from './user-stats.js';
import { dayRange, daysHtml, fetchPlays, fetchSummary, monthRange, monthsHtml, playsHtml, PLAYS_PAGE } from './history-view.js';

const $ = (id) => document.getElementById(id);
const tabs = [...document.querySelectorAll('#stats-dialog [role="tab"]')];
const panels = { stats: $('stats-body'), history: $('history-body') };
const body = panels.history;
const fetchImpl = globalThis.fetch?.bind(globalThis);

const cards = [...document.querySelectorAll('#games > li[data-game]')];
const names = Object.fromEntries(cards.map((li) => [li.dataset.game, li.querySelector('.name')?.textContent ?? li.dataset.game]));

const EMPTY = (text) => `<p class="stats-empty">${text}</p>`;
let token = 0; // 古い読み込みの結果で、新しい表示を上書きしない
let day = null; // いま開いている日と、読んだ1回ずつ
let plays = [];
let cursor = null;

const show = (html) => { body.innerHTML = html; };
const begin = () => {
    token += 1;
    show(EMPTY('読み込み中…'));
    return token;
};
const context = () => {
    const name = currentUser();
    const url = resolveStatsUrl();
    if (!name) return { error: 'ログインすると、遊んだ履歴が見られます' };
    if (!url || !fetchImpl) return { error: '記録のサーバーがまだ用意されていません' };
    return { name, url };
};

async function showMonths() {
    const { name, url, error } = context();
    if (error) return show(EMPTY(error));
    const mine = begin();
    const summary = await fetchSummary(fetchImpl, url, { name, by: 'month' });
    if (mine === token) show(summary ? monthsHtml(summary, names) : EMPTY('履歴を読み込めませんでした'));
}

async function showMonth(month) {
    const { name, url, error } = context();
    const range = monthRange(month);
    if (error || !range) return show(EMPTY(error ?? '月の形が違います'));
    const mine = begin();
    const summary = await fetchSummary(fetchImpl, url, { name, by: 'day', ...range });
    if (mine === token) show(summary ? daysHtml(month, summary, names) : EMPTY('履歴を読み込めませんでした'));
    body.scrollIntoView?.({ block: 'start' });
}

async function showDay(next, { append = false } = {}) {
    const { name, url, error } = context();
    const range = dayRange(next);
    if (error || !range) return show(EMPTY(error ?? '日の形が違います'));
    const mine = append ? token : begin();
    const page = await fetchPlays(fetchImpl, url, { name, ...range, cursor: append ? cursor : null, limit: PLAYS_PAGE });
    if (mine !== token) return;
    if (!page) return show(EMPTY('履歴を読み込めませんでした'));
    day = next;
    plays = append ? [...plays, ...page.items] : page.items;
    cursor = page.cursor;
    show(playsHtml(day, plays, names, { more: Boolean(cursor) }));
}

body.addEventListener('click', (event) => {
    const target = event.target.closest?.('[data-action]');
    if (!target) return;
    const { action, period } = target.dataset;
    if (action === 'months') showMonths();
    else if (action === 'month') showMonth(period);
    else if (action === 'day') showDay(period);
    else if (action === 'more' && day && cursor) {
        target.disabled = true;
        showDay(day, { append: true });
    }
});

const select = (name) => {
    for (const tab of tabs) {
        const selected = tab.dataset.tab === name;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        panels[tab.dataset.tab].hidden = !selected;
    }
    if (name === 'history') showMonths();
};

for (const tab of tabs) tab.addEventListener('click', () => select(tab.dataset.tab));
// 開くたびに「成績」から（stats.js が中身を読み込む）
$('stats-open').addEventListener('click', () => select('stats'));
