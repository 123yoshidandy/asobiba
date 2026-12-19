// 入口のページの検索・絞り込みの画面。カードとボタンは build-site.mjs が HTML に書き出し、ここでは表示を切り替える
// お気に入り：カードの ☆ で付け外しし、「★ お気に入り」で絞る。ログインしていればサーバーに置く（favorites.js）
import { createFavorites } from './favorites.js';
import { sharedSettings } from './settings-model.js';
import { createRecent, recentShelf, frequentShelf, SHOWN } from './recent.js';
import { currentUser, resolveStatsUrl } from './user-stats.js';
import { EMPTY_STATE, queryWords, parseState, stateToSearch, isEmptyState, activeFilterCount, clearFilters, toggleChoice, cycleGenre, hasExplicitConditions, createFilterMemory, isBeginnerPreset, toggleBeginner, TIME_CHOICES, WEIGHT_CHOICES, nextPlayed, matches, sortGames, unplayedOnly, resultsHeading, pickRandom, pickCandidates } from './filter.js';

const panel = document.getElementById('filters');
const input = document.getElementById('q');
const count = document.getElementById('count');
const empty = document.getElementById('empty');
const toggle = document.getElementById('filter-toggle');
const toggleCount = document.getElementById('filter-count');
const groups = document.getElementById('filter-groups');
const clear = document.getElementById('filter-clear');
const chips = [...panel.querySelectorAll('button[data-key]')];
const favFilter = document.getElementById('fav-filter');
const easyFilter = document.getElementById('easy-filter');
const playedFilter = document.getElementById('played-filter');
const emptyText = document.getElementById('empty-text');
const main = document.querySelector('main');
const results = document.getElementById('results');
const resultsTitle = document.getElementById('results-title');
const genres = chips.filter((b) => b.dataset.key === 'genre' && b.dataset.value).map((b) => b.dataset.value);
// いくつでも選べる絞り込み（ボタンの key → 状態の名前）と、その選択肢の並び
const MULTI = { genre: 'genres', time: 'times', weight: 'weights' };
const choicesOf = { genre: genres, time: TIME_CHOICES, weight: WEIGHT_CHOICES };

const list = document.getElementById('games');
const cards = [...list.querySelectorAll(':scope > li')].map((li) => ({
    li,
    search: li.dataset.search,
    name: li.dataset.name ?? '',
    keywords: li.dataset.keywords ?? '',
    players: li.dataset.players.split(' ').filter(Boolean).map(Number),
    genres: li.dataset.genres.split('|').filter(Boolean),
    // 時間は「短い 長い」、難しさは 1〜5。書いていないゲームは空
    minutes: li.dataset.minutes ? li.dataset.minutes.split(' ').map(Number) : null,
    timeLevel: li.dataset.timeLevel || null,
    weightLevel: li.dataset.weightLevel || null,
    weight: li.dataset.weight ? Number(li.dataset.weight) : null,
    star: li.querySelector('.fav'),
    added: li.dataset.added || null,
    fav: false,
    played: false
}));

const cardsByGame = new Map(cards.map((card) => [card.li.dataset.game, card]));
// 横並びの欄（「最近遊んだゲーム」「よく遊んでいるゲーム」「遊んだことのないゲーム」）：カードのリンクを複製して並べる。対象がなければ欄ごと隠す
// 押したときに「最近」の印を付けられるよう、複製した li にもゲーム名を持たせる
// 回数の表示（.mine）は、記録が届くたびに元のカードから写し直す（複製したあとで記録が届くので、複製のときだけでは空のまま。#159）
const createShelf = (sectionId, listId) => {
    const section = document.getElementById(sectionId);
    const shelf = document.getElementById(listId);
    let key = null;
    return (rest) => {
        if (!section) return;
        const next = rest.map((card) => card.li.dataset.game).join('|');
        if (next !== key) {
            key = next;
            shelf.replaceChildren(...rest.map((card) => {
                const li = document.createElement('li');
                li.dataset.game = card.li.dataset.game;
                li.append(card.li.querySelector('a').cloneNode(true));
                return li;
            }));
        }
        for (const li of shelf.children) {
            const source = cardsByGame.get(li.dataset.game)?.li.querySelector('.mine');
            const badge = li.querySelector('.mine');
            if (source && badge) {
                badge.textContent = source.textContent;
                badge.hidden = source.hidden;
            }
        }
        section.hidden = rest.length === 0;
    };
};
const showRecent = createShelf('recent', 'recent-list');
const showFrequent = createShelf('frequent', 'frequent-list');
const showUnplayed = createShelf('unplayed', 'unplayed-list');
// 遊んだゲームが分かるまでは「遊んだことのないゲーム」を出さない（分からないうちは、遊んだものまで対象になってしまうため）
let playedReady = false;
// 記録（stats.js）が知らせた、遊んだ時刻（送れていない結果・サーバーの lastPlayedAt）と、ゲームごとの回数
let pendingRecent = [];
let playCounts = {};
// 一覧の標準の並び（名前の読みの順。build-site.mjs が書き出した順）。回数が同じときの並びに使う
const readingOrder = cards.map((card) => card.li.dataset.game);
const renderShelves = () => {
    const ordered = [...list.children].map((li) => cardsByGame.get(li.dataset.game)).filter(Boolean);
    const toCards = (games) => games.map((game) => cardsByGame.get(game)).filter(Boolean).slice(0, SHOWN);
    // 最近：時刻の分かるもの（端末・待ち行列・サーバーの lastPlayedAt）だけを新しい順（recent.js の recentShelf）
    // 設定（settings.js）で隠した欄は、空にして隠す
    const { shelves } = settings.get();
    showRecent(shelves.recent ? toCards(recentShelf({ timed: recent.list(pendingRecent) })) : []);
    // よく遊んでいる：記録のあるゲームを回数の多い順、同じ回数なら読みの順（recent.js の frequentShelf）。名前・記録がなければ隠れる
    showFrequent(shelves.frequent ? toCards(frequentShelf({ plays: playCounts, order: readingOrder })) : []);
    showUnplayed(shelves.unplayed && playedReady ? unplayedOnly(ordered) : []);
};

const storage = (() => {
    try {
        return localStorage;
    } catch {
        return null;
    }
})();
const recent = createRecent({ storage });
const settings = sharedSettings();
const favorites = createFavorites({ storage, fetchImpl: globalThis.fetch?.bind(globalThis), user: currentUser, url: resolveStatsUrl });

// 絞り込み・並び替えの最終状態の保存（設定の「絞り込みを覚える」がオンのとき）。URL に条件の指定があれば、URL を優先する
const memory = createFilterMemory({ storage });
let state = parseState(location.search, genres);
if (settings.get().rememberFilters && !hasExplicitConditions(location.search)) {
    const saved = memory.load();
    if (saved) {
        state = { ...parseState(saved, genres), open: state.open };
        history.replaceState(null, '', `${location.pathname}${stateToSearch(state)}${location.hash}`);
    }
}
const persistFilters = () => memory.save(settings.get().rememberFilters ? state : EMPTY_STATE);

// 「ランダム」：いま表示されているゲームから9本ほどを候補として出す。もう一度押すと入れ替え。
// 「この中から1つ選ぶ」で候補から1本を、カードを見える位置に動かして強調する（何も保存しない）
const randomButton = document.getElementById('random-pick');
const pickPanel = document.getElementById('pick-panel');
const pickList = document.getElementById('pick-list');
const pickOne = document.getElementById('pick-one');
const pickNote = document.getElementById('pick-note');
const pickLink = document.getElementById('pick-link');
let candidates = [];
let picked = null;
const clearPicked = () => { picked?.li.classList.remove('picked'); picked = null; pickNote.hidden = true; };
const renderCandidates = () => {
    pickList.replaceChildren(...candidates.map((card) => {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = card.li.querySelector('a').getAttribute('href');
        const img = card.li.querySelector('img');
        if (img) {
            const icon = document.createElement('img');
            icon.src = img.getAttribute('src');
            icon.alt = '';
            icon.width = 88;
            icon.height = 88;
            a.append(icon);
        }
        const name = document.createElement('span');
        name.textContent = card.li.querySelector('.name').textContent;
        a.append(name);
        li.append(a);
        return li;
    }));
    pickPanel.hidden = candidates.length === 0;
};
randomButton?.addEventListener('click', () => {
    const shownCards = cards.filter((card) => !card.li.hidden);
    if (shownCards.length === 0) return;
    clearPicked();
    candidates = pickCandidates(shownCards);
    renderCandidates();
});
pickOne.addEventListener('click', () => {
    const next = pickRandom(candidates);
    if (!next) return;
    clearPicked();
    picked = next;
    next.li.classList.add('picked');
    pickLink.textContent = next.li.querySelector('.name').textContent;
    pickLink.href = next.li.querySelector('a').getAttribute('href');
    pickNote.hidden = false;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    next.li.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
});

let sorted
 = null;
const render = () => {
    // 並べる順（または、並べる順を決めていないときの検索の語）が変わったときだけ、カードを並べ直す。検索中は名前に当たったものが先
    const order = `${state.sort ?? ''}|${state.sort ? '' : queryWords(state.q).join(' ')}`;
    if (sorted !== order) {
        sorted = order;
        list.append(...sortGames(cards, state.sort, state.q).map((card) => card.li));
    }
    const favs = new Set(favorites.list());
    let shown = 0;
    for (const card of cards) {
        card.fav = favs.has(card.li.dataset.game);
        card.star.textContent = card.fav ? '★' : '☆';
        card.star.setAttribute('aria-pressed', String(card.fav));
        const hit = matches(card, state);
        card.li.hidden = !hit;
        if (hit) shown++;
    }
    for (const chip of chips) {
        const { key, value } = chip.dataset;
        // ジャンルは選んだものすべてを押した見た目にし、1つも選んでいなければ「すべて」を押した見た目にする
        const excluded = key === 'genre' && value !== '' && state.excludeGenres.includes(value);
        const pressed = key in MULTI
            ? (value === '' ? state[MULTI[key]].length === 0 && !(key === 'genre' && state.excludeGenres.length > 0) : state[MULTI[key]].includes(value))
            : String(state[key] ?? '') === value;
        chip.setAttribute('aria-pressed', String(pressed));
        // 除外しているジャンルは、取り消し線で示す（見た目は CSS の data-excluded）
        if (excluded) { chip.dataset.excluded = 'true'; chip.setAttribute('aria-label', `${value}（除外）`); }
        else if (chip.dataset.excluded) { delete chip.dataset.excluded; chip.removeAttribute('aria-label'); }
    }
    if (input.value !== state.q) input.value = state.q;
    favFilter.setAttribute('aria-pressed', String(state.fav));
    easyFilter.setAttribute('aria-pressed', String(isBeginnerPreset(state)));
    playedFilter.setAttribute('aria-pressed', String(Boolean(state.played)));
    playedFilter.textContent = state.played === 'no' ? '未プレイ' : 'プレイ済';
    emptyText.textContent = state.fav && favs.size === 0
        ? 'お気に入りはまだありません。カードの ☆ を押すと足せます'
        : '条件に合うゲームはありません';
    // 閉じていても、選んでいる条件があれば数と「解除」を出す（隠れた条件で本数が減って見えるのを防ぐ）
    const active = activeFilterCount(state);
    toggle.setAttribute('aria-expanded', String(state.open));
    toggle.classList.toggle('active', active > 0);
    toggleCount.textContent = active > 0 ? `（${active}）` : '';
    groups.hidden = !state.open;
    clear.hidden = active === 0;
    const filtered = !isEmptyState(state);
    count.textContent = filtered ? `${cards.length} 本中 ${shown} 本` : '';
    document.querySelectorAll('[data-reset]').forEach((b) => { b.disabled = !filtered; });
    empty.hidden = shown > 0;
    resultsTitle.textContent = resultsHeading(filtered, shown, cards.length);
    // 絞っているあいだは、結果を検索欄のすぐ下（横並びの欄の上）に出す。順番を入れ替えるので、読み上げ・Tab の順も見た目と同じになる
    if (filtered) { if (main.firstElementChild !== results) main.prepend(results); }
    else if (main.lastElementChild !== results) main.append(results);
    if (randomButton) randomButton.disabled = shown === 0;
    if (picked?.li.hidden) clearPicked();
    // 絞り込みが変わって見えなくなったゲームは、候補から外す（0本になれば候補の欄ごと閉じる）
    if (candidates.some((card) => card.li.hidden)) { candidates = candidates.filter((card) => !card.li.hidden); renderCandidates(); }
    renderShelves();
};

const update = (next) => {
    state = { ...state, ...next };
    history.replaceState(null, '', `${location.pathname}${stateToSearch(state)}${location.hash}`);
    persistFilters();
    render();
};

input.addEventListener('input', () => update({ q: input.value }));
// 送信してもページを読み直さない（スマホのキーボードの「検索」で閉じるだけ）
input.form.addEventListener('submit', (event) => { event.preventDefault(); input.blur(); });

for (const chip of chips) {
    chip.addEventListener('click', () => {
        const { key, value } = chip.dataset;
        if (key === 'genre' && value !== '') update(cycleGenre(state, value, genres));
        else if (key in MULTI) update({ [MULTI[key]]: value === '' ? [] : toggleChoice(state[MULTI[key]], value, choicesOf[key]) });
        else update({ [key]: value === '' ? null : key === 'players' ? Number(value) : value });
    });
}

toggle.addEventListener('click', () => update({ open: !state.open }));
favFilter.addEventListener('click', () => update({ fav: !state.fav }));
easyFilter.addEventListener('click', () => update(toggleBeginner(state)));
playedFilter.addEventListener('click', () => update({ played: nextPlayed(state.played) }));

for (const card of cards) {
    card.star.hidden = false;
    card.star.addEventListener('click', () => favorites.toggle(card.li.dataset.game));
}
favorites.subscribe(render);
// ゲームを開いたら「最近遊んだゲーム」に印を付ける（カード・横並びのどれからでも。押したあとは、そのゲームのページに移る）
document.addEventListener('click', (event) => {
    const li = event.target.closest?.('li[data-game]');
    if (li && event.target.closest('a')) recent.touch(li.dataset.game);
});
// 記録（stats.js）が遊んだゲームを知らせたら、絞り込みに使う（ログインしていないときは、すべて「ない」）
document.addEventListener('portal-stats', (event) => {
    const played = new Set(event.detail?.games ?? []);
    pendingRecent = event.detail?.recent ?? [];
    playCounts = event.detail?.plays ?? {};
    for (const card of cards) card.played = played.has(card.li.dataset.game);
    playedReady = true;
    render();
});
// ログイン・ログアウト（stats.js が知らせる）、ほかのタブでの変更、ページに戻ってきたときに、サーバーと合わせる
document.addEventListener('portal-account', () => favorites.sync());
// 設定（settings.js）で、横並びの欄の表示を変えたとき
document.addEventListener('portal-settings', () => { persistFilters(); render(); });
window.addEventListener('storage', (event) => {
    if (event.key === 'netplay.name') favorites.sync();
    else if (event.key?.startsWith('portal.favorites') || event.key === 'asobiba.settings') render();
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') favorites.sync(); });
window.addEventListener('online', () => favorites.sync());
clear.addEventListener('click', () => update(clearFilters(state)));

// 「条件をクリア」は検索の文字も含めてすべて外す（欄の開け閉めは残す）
document.querySelectorAll('[data-reset]').forEach((button) => {
    button.addEventListener('click', () => update({ ...EMPTY_STATE, open: state.open }));
});

panel.hidden = false;
render();
favorites.sync();
