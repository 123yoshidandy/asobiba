// 入口のページの「記録」のダイアログのタブの切り替えと「履歴」タブ（表示の中身は history-view.js。ダイアログとタブは build-site.mjs が HTML に書き出す）
// 「オンライン」（みんなの順位）・「オフライン」（自分の成績）タブの中身は stats.js（タブを切り替えたら 'stats-tab' で知らせる）
// 「履歴」を押すと、月の一覧 → 日の一覧 → その日の1回ずつ、と掘り下げる。オンライン・オフラインで絞れる
import { currentUser, resolveStatsUrl } from './user-stats.js';
import { dayRange, daysHtml, fetchPlays, fetchSummary, filterHtml, monthRange, monthsHtml, playsHtml, PLAYS_PAGE } from './history-view.js';

const $ = (id) => document.getElementById(id);
const tabs = [...document.querySelectorAll('#stats-dialog [role="tab"]')];
const panels = { online: $('online-body'), offline: $('offline-body'), history: $('history-body') };
const body = panels.history;
const fetchImpl = globalThis.fetch?.bind(globalThis);

const cards = [...document.querySelectorAll('#games > li[data-game]')];
const names = Object.fromEntries(cards.map((li) => [li.dataset.game, li.querySelector('.name')?.textContent ?? li.dataset.game]));

const EMPTY = (text) => `<p class="stats-empty">${text}</p>`;
let token = 0; // 古い読み込みの結果で、新しい表示を上書きしない
let day = null; // いま開いている日と、読んだ1回ずつ
let plays = [];
let cursor = null;
let mode = null;  // 絞り込み：null（すべて）・'online'・'offline'
let view = { kind: 'months', period: '' }; // いま開いている画面（絞りを変えたら、同じ画面を読み直す）

const show = (html, { filter = false } = {}) => { body.innerHTML = (filter ? filterHtml(mode) : '') + html; };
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
    view = { kind: 'months', period: '' };
    const mine = begin();
    const summary = await fetchSummary(fetchImpl, url, { name, by: 'month', mode });
    if (mine === token) show(summary ? monthsHtml(summary, names) : EMPTY('履歴を読み込めませんでした'), { filter: Boolean(summary) });
}

async function showMonth(month) {
    const { name, url, error } = context();
    const range = monthRange(month);
    if (error || !range) return show(EMPTY(error ?? '月の形が違います'));
    view = { kind: 'month', period: month };
    const mine = begin();
    const summary = await fetchSummary(fetchImpl, url, { name, by: 'day', mode, ...range });
    if (mine === token) show(summary ? daysHtml(month, summary, names) : EMPTY('履歴を読み込めませんでした'), { filter: Boolean(summary) });
    body.scrollIntoView?.({ block: 'start' });
}

async function showDay(next, { append = false } = {}) {
    const { name, url, error } = context();
    const range = dayRange(next);
    if (error || !range) return show(EMPTY(error ?? '日の形が違います'));
    view = { kind: 'day', period: next };
    const mine = append ? token : begin();
    const page = await fetchPlays(fetchImpl, url, { name, ...range, cursor: append ? cursor : null, limit: PLAYS_PAGE });
    if (mine !== token) return;
    if (!page) {
        // 「もっと見る」の失敗では、いま見ている一覧を残してボタンを戻す
        if (append) {
            const more = body.querySelector('[data-action="more"]');
            if (more) more.disabled = false;
            return;
        }
        return show(EMPTY('履歴を読み込めませんでした'));
    }
    day = next;
    plays = append ? [...plays, ...page.items] : page.items;
    cursor = page.cursor;
    renderDay();
}

// 1回ずつの絞りは、読んだ分から選ぶ（サーバーは時刻の順に返すだけ。1日の件数は少ない）
function renderDay() {
    show(playsHtml(day, mode ? plays.filter((p) => p.mode === mode) : plays, names, { more: Boolean(cursor) }), { filter: true });
}

body.addEventListener('click', (event) => {
    const target = event.target.closest?.('[data-action]');
    if (!target) return;
    const { action, period } = target.dataset;
    if (action === 'mode') {
        mode = period || null;
        if (view.kind === 'month') showMonth(view.period);
        else if (view.kind === 'day' && day === view.period && plays.length) renderDay(); // 読んだ分を絞り直すだけ（読み直すと「もっと見る」の分が消える）
        else if (view.kind === 'day') showDay(view.period);
        else showMonths();
    } else if (action === 'months') showMonths();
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
    document.dispatchEvent(new CustomEvent('stats-tab', { detail: { tab: name } }));
};

for (const tab of tabs) tab.addEventListener('click', () => select(tab.dataset.tab));
// 開くたびに「オンライン」から（stats.js が中身を読み込む）
$('stats-open').addEventListener('click', () => select('online'));
