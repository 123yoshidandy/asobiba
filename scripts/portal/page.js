// 入口のページの検索・絞り込みの画面。カードとボタンは build-site.mjs が HTML に書き出し、ここでは表示を切り替える
// お気に入り：カードの ☆ で付け外しし、「★ お気に入り」で絞る。ログインしていればサーバーに置く（favorites.js）
import { createFavorites } from './favorites.js';
import { sharedSettings } from './settings-model.js';
import { createRecent, recentShelf, frequentShelf, resumeShelf, similarShelf, SHOWN, RESUME_SHOWN } from './recent.js';
import { currentUser, resolveStatsUrl } from './user-stats.js';
import { EMPTY_STATE, queryWords, parseState, stateToSearch, isEmptyState, activeFilterCount, clearFilters, cycleGenre, hasExplicitConditions, createFilterMemory, isBeginnerPreset, toggleBeginner, TIME_CHOICES, WEIGHT_CHOICES, WEIGHT_LABELS, PLAYER_MIN, MANY_PLAYERS, normalizeRank, normalizePlayers, nextPlayed, matches, sortGames, resultsHeading, variantHits, variantHref, normalize, pickAgain, pickCandidates, toggleChoice, SUBGENRES, availableSubgenres } from './filter.js';
import { createInfo } from './info.js';
import { createNews, newsText } from './news.js';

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

const list = document.getElementById('games');
const cards = [...list.querySelectorAll(':scope > li')].map((li) => ({
    li,
    search: li.dataset.search,
    name: li.dataset.name ?? '',
    keywords: li.dataset.keywords ?? '',
    players: li.dataset.players.split(' ').filter(Boolean).map(Number),
    genres: li.dataset.genres.split('|').filter(Boolean),
    subs: (li.dataset.subs ?? '').split('|').filter(Boolean),
    description: '',
    variants: (li.dataset.variants ?? '').split('|').filter(Boolean),
    hit: li.querySelector('.hit'),
    textOnly: (li.dataset.textOnly ?? '').split('|').filter(Boolean),
    // 時間は「短い 長い」、難しさは 1〜5。書いていないゲームは空
    minutes: li.dataset.minutes ? li.dataset.minutes.split(' ').map(Number) : null,
    // 全ゲームを短い順・かんたんな順に並べたときの順位（シークバーの範囲）と、その目安（時間は分、難しさは段階）
    timeRank: li.dataset.timeRank ? Number(li.dataset.timeRank) : null,
    timeValue: li.dataset.timeValue ? Number(li.dataset.timeValue) : null,
    weightRank: li.dataset.weightRank ? Number(li.dataset.weightRank) : null,
    weightLevel: li.dataset.weightLevel || null,
    weight: li.dataset.weight ? Number(li.dataset.weight) : null,
    star: li.querySelector('.fav'),
    added: li.dataset.added || null,
    fav: false,
    played: false
}));

const cardsByGame = new Map(cards.map((card) => [card.li.dataset.game, card]));
// 横並びの欄（「最近遊んだゲーム」「よく遊んでいるゲーム」）：カードのリンクを複製して並べる。対象がなければ欄ごと隠す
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
                const link = card.li.querySelector('a').cloneNode(true);
                li.append(link);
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
const showResume = createShelf('resume', 'resume-list');
const showRecent = createShelf('recent', 'recent-list');
const showFrequent = createShelf('frequent', 'frequent-list');
const showSimilar = createShelf('similar', 'similar-list');
const similarTitle = document.getElementById('similar-title');
// 「途中のゲーム」は5本まで。多ければ「もっと見る」で全部を折り返して出す
const resumeMore = document.getElementById('resume-more');
let resumeExpanded = false;
resumeMore?.addEventListener('click', () => { resumeExpanded = !resumeExpanded; renderShelves(); });
const renderResume = (all) => {
    showResume(resumeExpanded ? all : all.slice(0, RESUME_SHOWN));
    if (!resumeMore) return;
    resumeMore.hidden = all.length <= RESUME_SHOWN;
    resumeMore.textContent = resumeExpanded ? '閉じる' : `もっと見る（あと${all.length - RESUME_SHOWN}本）`;
    resumeMore.setAttribute('aria-expanded', String(resumeExpanded));
    document.getElementById('resume-list').classList.toggle('expanded', resumeExpanded);
};
// 記録（stats.js）が知らせた、遊んだ時刻（送れていない結果・サーバーの lastPlayedAt）と、ゲームごとの回数
let pendingRecent = [];
let playCounts = {};
// 一覧の標準の並び（名前の読みの順。build-site.mjs が書き出した順）。回数が同じときの並びに使う
const readingOrder = cards.map((card) => card.li.dataset.game);
const renderShelves = () => {
    const toCards = (games) => games.map((game) => cardsByGame.get(game)).filter(Boolean).slice(0, SHOWN);
    // 最近：時刻の分かるもの（端末・待ち行列・サーバーの lastPlayedAt）だけを新しい順（recent.js の recentShelf）
    // 設定（settings.js）で隠した欄は、空にして隠す
    const { shelves } = settings.get();
    // 途中のゲーム：途中の対局が端末に残っているゲーム（recent.js の resumeShelf）
    renderResume(shelves.resume ? resumeShelf({ storage, timed: recent.list(pendingRecent), order: readingOrder }).map((game) => cardsByGame.get(game)).filter(Boolean) : []);
    showRecent(shelves.recent ? toCards(recentShelf({ timed: recent.list(pendingRecent) })) : []);
    // よく遊んでいる：記録のあるゲームを回数の多い順、同じ回数なら読みの順（recent.js の frequentShelf）。名前・記録がなければ隠れる
    showFrequent(shelves.frequent ? toCards(frequentShelf({ plays: playCounts, order: readingOrder })) : []);
    // 〜が好きなら：直近に遊んだゲームに似た、まだ遊んでいないゲーム（recent.js の similarShelf）
    const opened = recentShelf({ timed: recent.list(pendingRecent) });
    const base = shelves.similar ? opened.find((game) => cardsByGame.has(game)) : null;
    if (base && similarTitle) similarTitle.textContent = `「${cardsByGame.get(base).li.querySelector('.name')?.textContent ?? base}」が好きなら`;
    showSimilar(base ? toCards(similarShelf({
        base,
        played: new Set([...opened, ...Object.keys(playCounts).filter((game) => playCounts[game] > 0)]),
        games: cards.map((card) => ({ game: card.li.dataset.game, genres: card.genres, players: card.players, weight: card.weight, minutes: card.minutes }))
    })) : []);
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

// 範囲のシークバー（人数・遊ぶ時間・難しさ）：2つの摘み（lo・hi）。順位は build-site.mjs が data-time-rank などに書いた、全ゲームの中の順位
const RANGE_CHOICES = { time: TIME_CHOICES, weight: WEIGHT_CHOICES };
const ranges = Object.fromEntries([...panel.querySelectorAll('.range')].map((el) => [el.dataset.range, {
    el,
    min: Number(el.dataset.min),
    max: Number(el.dataset.max),
    lo: el.querySelector('[data-thumb="lo"]'),
    hi: el.querySelector('[data-thumb="hi"]'),
    fill: el.querySelector('.range-fill'),
    readout: el.querySelector('.range-readout')
}]));
// 古い URL を読み替えるための、順位の数と段階ごとの本数
const scale = Object.fromEntries(['time', 'weight'].map((key) => {
    const counts = (ranges[key]?.el.dataset.levels ?? '').split(' ').filter(Boolean).map(Number);
    return [key, { total: ranges[key] ? ranges[key].max + 1 : 0, levels: RANGE_CHOICES[key].map((level, i) => ({ level, count: counts[i] ?? 0 })) }];
}));
// 順位 → カード（目安の文字に使う）
const cardAtRank = { time: [], weight: [] };
for (const card of cards) {
    if (card.timeRank !== null) cardAtRank.time[card.timeRank] = card;
    if (card.weightRank !== null) cardAtRank.weight[card.weightRank] = card;
}
const readoutText = (key, [lo, hi], full) => {
    if (full) return 'すべて';
    if (key === 'players') return lo === hi ? (hi === MANY_PLAYERS ? `${hi}人以上` : `${lo}人`) : `${lo}〜${hi === MANY_PLAYERS ? `${hi}人以上` : `${hi}人`}`;
    const count = hi - lo + 1;
    if (key === 'time') {
        const [from, to] = [cardAtRank.time[lo]?.timeValue, cardAtRank.time[hi]?.timeValue];
        const text = from === to ? `${from}分ほど` : `${from}〜${to}分ほど`;
        return `${from == null || to == null ? '' : text}（${count}本）`;
    }
    const [from, to] = [WEIGHT_LABELS[cardAtRank.weight[lo]?.weightLevel], WEIGHT_LABELS[cardAtRank.weight[hi]?.weightLevel]];
    return `${from === to ? from ?? '' : `${from}〜${to}`}（${count}本）`;
};
const renderRange = (key, value) => {
    const r = ranges[key];
    if (!r) return;
    const [lo, hi] = value ?? [r.min, r.max];
    r.lo.value = String(lo);
    r.hi.value = String(hi);
    const span = Math.max(1, r.max - r.min);
    // 摘みの中心は、左右 14px の内側（摘みの半分の幅）を等分した位置
    const at = (n) => `calc(14px + (100% - 28px) * ${(n - r.min) / span})`;
    r.fill.style.left = at(lo);
    r.fill.style.right = `calc(100% - ${at(hi)})`;
    // 2つの摘みが重なったとき、端に寄っているほうを下にして、もう一方を動かせるようにする
    r.lo.style.zIndex = lo - r.min > (r.max - r.min) / 2 ? '2' : '1';
    r.hi.style.zIndex = lo - r.min > (r.max - r.min) / 2 ? '1' : '2';
    r.readout.textContent = readoutText(key, [lo, hi], value === null);
    r.el.closest('.group').dataset.active = String(value !== null);
};
const normalizeBy = { players: (range) => normalizePlayers(range), time: (range) => normalizeRank(range, scale.time.total), weight: (range) => normalizeRank(range, scale.weight.total) };

// 絞り込み・並び替えの最終状態の保存（設定の「絞り込みを覚える」がオンのとき）。URL に条件の指定があれば、URL を優先する
const memory = createFilterMemory({ storage, scale });
let state = parseState(location.search, genres, scale);
if (settings.get().rememberFilters && !hasExplicitConditions(location.search)) {
    const saved = memory.load();
    if (saved) {
        state = { ...parseState(saved, genres, scale), open: state.open };
        history.replaceState(null, '', `${location.pathname}${stateToSearch(state, scale)}${location.hash}`);
    }
}
const persistFilters = () => memory.save(settings.get().rememberFilters ? state : EMPTY_STATE);

// 「おまかせ」：いま表示されているゲーム（絞り込んでいれば、その中）から9本ほどを候補として出す。
// 出ているときにもう一度押すと閉じ、閉じたあとに押すと引き直す。「おまかせで1本」は表示中の全部から1本を欄の中に見せ、
// 「もう一度」で引き直す（直前の1本は続けて出さない。何も保存しない）
const randomButton = document.getElementById('random-pick');
const pickPanel = document.getElementById('pick-panel');
const pickList = document.getElementById('pick-list');
const pickOne = document.getElementById('pick-one');
const pickNote = document.getElementById('pick-note');
const pickLink = document.getElementById('pick-link');
let candidates = [];
let picked = null;
let lastPicked = null;
const clearPicked = () => { picked?.li.classList.remove('picked'); picked = null; pickNote.hidden = true; pickOne.textContent = 'おまかせで1本'; };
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
    randomButton?.setAttribute('aria-expanded', String(candidates.length > 0));
    randomButton?.setAttribute('aria-pressed', String(candidates.length > 0));
};
const closeCandidates = () => { clearPicked(); candidates = []; renderCandidates(); };
const drawCandidates = () => {
    const shownCards = cards.filter((card) => !card.li.hidden);
    clearPicked();
    candidates = pickCandidates(shownCards);
    renderCandidates();
};
randomButton?.addEventListener('click', () => {
    if (candidates.length > 0) closeCandidates();
    else drawCandidates();
});
pickOne.addEventListener('click', () => {
    const next = pickAgain(cards.filter((card) => !card.li.hidden), lastPicked);
    if (!next) return;
    clearPicked();
    picked = lastPicked = next;
    next.li.classList.add('picked');
    const icon = next.li.querySelector('img')?.cloneNode();
    if (icon) { icon.width = 56; icon.height = 56; icon.loading = 'eager'; }
    pickLink.replaceChildren(...(icon ? [icon] : []), next.li.querySelector('.name').textContent);
    pickLink.href = next.li.querySelector('a').getAttribute('href');
    pickNote.hidden = false;
    pickOne.textContent = 'もう一度';
});

// 検索で当たった遊び方は、札の下に出す。選んで開けるものは「ゲーム名：遊び方」のリンク、開けないものは文字だけ
const renderHit = (card, found) => {
    card.hit.hidden = found.length === 0;
    const key = found.join('|');
    if (card.hit.dataset.found === key) return;
    card.hit.dataset.found = key;
    const name = card.li.querySelector('.name').textContent;
    const links = found.filter((variant) => !card.textOnly.includes(variant)).map((variant) => {
        const a = document.createElement('a');
        a.href = variantHref(card.li.querySelector('a').getAttribute('href'), variant);
        a.textContent = `${name}：${variant}`;
        return a;
    });
    const rest = found.filter((variant) => card.textOnly.includes(variant));
    card.hit.replaceChildren(...links, ...(rest.length > 0 ? [`遊び方：${rest.join('・')}`] : []));
};

let sorted = null;
const subGroup = document.getElementById('sub-group');
const render = () => {
    // 札の人数・時間（設定で消せる）
    document.documentElement.classList.toggle('no-card-meta', !settings.get().cardInfo);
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
        const found = hit ? variantHits(card, state.q) : [];
        renderHit(card, found);
    }
    for (const [key, value] of Object.entries({ players: state.players, time: state.time, weight: state.weight })) renderRange(key, value);
    for (const chip of chips) {
        const { key, value } = chip.dataset;
        // ジャンルは選んだものすべてを押した見た目にし、1つも選んでいなければ「すべて」を押した見た目にする
        const excluded = key === 'genre' && value !== '' && state.excludeGenres.includes(value);
        if (key === 'sub') chip.hidden = !availableSubgenres(state.genres).includes(value);
        const pressed = key === 'sub'
            ? state.subs.includes(value)
            : key === 'genre'
            ? (value === '' ? state.genres.length === 0 && state.excludeGenres.length === 0 : state.genres.includes(value))
            : String(state[key] ?? '') === value;
        chip.setAttribute('aria-pressed', String(pressed));
        // 除外しているジャンルは、取り消し線で示す（見た目は CSS の data-excluded）
        if (excluded) { chip.dataset.excluded = 'true'; chip.setAttribute('aria-label', `${value}（除外）`); }
        else if (chip.dataset.excluded) { delete chip.dataset.excluded; chip.removeAttribute('aria-label'); }
    }
    if (subGroup) subGroup.hidden = availableSubgenres(state.genres).length === 0;
    if (input.value !== state.q) input.value = state.q;
    favFilter.setAttribute('aria-pressed', String(state.fav));
    easyFilter.setAttribute('aria-pressed', String(isBeginnerPreset(state, scale)));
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
    // 絞り込みが変わって見えなくなったゲームが候補にあれば、いまの絞り込みの中から引き直す（候補が出ているときだけ。0本になれば閉じる）
    if (candidates.some((card) => card.li.hidden)) {
        if (shown === 0) closeCandidates();
        else drawCandidates();
    }
    renderShelves();
};

const update = (next) => {
    state = { ...state, ...next };
    // 描画を先にする。URL と保存は、摘みを動かし続けても 1 回にまとめる（history.replaceState は短時間に呼びすぎると例外になる（Safari は 30 秒に 100 回）ので、描画が止まらないようにする）
    render();
    scheduleSave();
};
let saveTimer = null;
const saveNow = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    try { history.replaceState(null, '', `${location.pathname}${stateToSearch(state, scale)}${location.hash}`); } catch { /* 呼びすぎの制限。次の機会に保存する */ }
    try { persistFilters(); } catch { /* 保存できなくても動く */ }
};
const scheduleSave = () => { if (saveTimer === null) saveTimer = setTimeout(saveNow, 250); };
addEventListener('pagehide', () => { if (saveTimer !== null) saveNow(); });

// 詳しい表示（札の「?」。info.js）。説明の文は、初めて開くか検索するときに読む
const info = createInfo({ cards });
let descriptionsRequested = false;
const loadDescriptions = () => {
    if (descriptionsRequested) return;
    descriptionsRequested = true;
    info.load().then((all) => {
        for (const card of cards) card.description = normalize(all[card.li.dataset.game] ?? '');
        sorted = null;
        render();
    }).catch(() => { descriptionsRequested = false; }); // 読めなければ、次に検索欄を使うときに読み直す
};

// 検索の別の呼び名（search-aliases.js）は、最初の画面では読まず、検索欄を使うときに読む
let aliasesRequested = false;
const loadAliases = () => {
    if (aliasesRequested) return;
    aliasesRequested = true;
    import('./search-aliases.js').then(({ withAliases }) => {
        for (const card of cards) card.search = withAliases(card.search, card.li.dataset.game, normalize);
        sorted = null;
        render();
    }).catch(() => { aliasesRequested = false; }); // 読めなければ、次に検索欄を使うときに読み直す
};
const loadSearchData = () => { loadAliases(); loadDescriptions(); };
input.addEventListener('focus', loadSearchData);
input.addEventListener('input', () => { loadSearchData(); update({ q: input.value }); });
// 送信してもページを読み直さない（スマホのキーボードの「検索」で閉じるだけ）
input.form.addEventListener('submit', (event) => { event.preventDefault(); input.blur(); });

for (const chip of chips) {
    chip.addEventListener('click', () => {
        const { key, value } = chip.dataset;
        if (key === 'genre' && value !== '') update(cycleGenre(state, value, genres));
        else if (key === 'genre') update({ genres: [], excludeGenres: [], subs: [] });
        else if (key === 'sub') update({ subs: toggleChoice(state.subs, value, SUBGENRES) });
        else update({ [key]: value === '' ? null : value });
    });
}
// シークバーの摘みを動かしたとき：下限が上限を越えないようにそろえ（動かしたほうが、もう一方に突き当たる）、全体になれば null（絞らない）にする
for (const [key, r] of Object.entries(ranges)) {
    for (const thumb of [r.lo, r.hi]) {
        thumb.addEventListener('input', () => {
            let [lo, hi] = [Number(r.lo.value), Number(r.hi.value)];
            if (lo > hi) { if (thumb === r.lo) lo = hi; else hi = lo; }
            update({ [key]: normalizeBy[key]([lo, hi]) });
            // 全体に戻ったときも、摘みの位置は動かした場所のまま（render が値をそろえる）
        });
    }
}

toggle.addEventListener('click', () => update({ open: !state.open }));
favFilter.addEventListener('click', () => update({ fav: !state.fav }));
easyFilter.addEventListener('click', () => update(toggleBeginner(state, scale)));
playedFilter.addEventListener('click', () => update({ played: nextPlayed(state.played) }));

for (const card of cards) {
    card.star.hidden = false;
    card.star.addEventListener('click', () => favorites.toggle(card.li.dataset.game));
}
favorites.subscribe(render);
// 「最近遊んだゲーム」の印は、一覧からゲームを開いたときには付けない（タイトル画面を見ただけで、遊んだことにならないように。#173）。
// ゲームの側が、遊び始めたとき（タイトル画面から始めたとき）に portal.recent へ書く（packages/pwa の pwa.js の markPlayStarted）
// 記録（stats.js）が遊んだゲームを知らせたら、絞り込みに使う（ログインしていないときは、すべて「ない」）
document.addEventListener('portal-stats', (event) => {
    const played = new Set(event.detail?.games ?? []);
    pendingRecent = event.detail?.recent ?? [];
    playCounts = event.detail?.plays ?? {};
    for (const card of cards) card.played = played.has(card.li.dataset.game);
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
window.addEventListener('pageshow', (event) => { if (event.persisted) render(); }); // 戻るで開き直したとき、途中の対局の有無を見直す
window.addEventListener('online', () => favorites.sync());
clear.addEventListener('click', () => update(clearFilters(state)));

// 「条件をクリア」は検索の文字も含めてすべて外す（欄の開け閉めは残す）
document.querySelectorAll('[data-reset]').forEach((button) => {
    button.addEventListener('click', () => update({ ...EMPTY_STATE, open: state.open }));
});

// 新しく足したゲームのお知らせ：前に見たときより後に足されたゲームを1行で出す（初めて開いた人には出さない。news.js）。
// 押すと、絞り込みを外して新着順にし、一覧へ移る。閉じると、次に増えるまで出さない
const newsBar = document.getElementById('news');
const news = createNews({ storage });
const addedGames = cards.map((card) => ({ game: card.li.dataset.game, name: card.li.querySelector('.name')?.textContent ?? card.li.dataset.game, added: card.added }));
const fresh = news.check(addedGames);
if (newsBar && fresh.length > 0) {
    const show = document.getElementById('news-show');
    show.textContent = newsText(fresh.map((game) => game.name));
    show.addEventListener('click', () => {
        update({ ...EMPTY_STATE, sort: 'new', open: state.open });
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
        results.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    });
    document.getElementById('news-close').addEventListener('click', () => {
        news.dismiss(addedGames);
        newsBar.hidden = true;
    });
    newsBar.hidden = false;
}

panel.hidden = false;
render();
if (state.q) loadSearchData();
favorites.sync();
