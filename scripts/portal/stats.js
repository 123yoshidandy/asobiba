// 入口のページのログイン（名前だけ）と「記録」の「オンライン」「オフライン」（自分の成績）。ボタンとダイアログは build-site.mjs が HTML に書き出す
// 右上：ログイン前は「ログイン」（押すと名前の入力のダイアログ）、ログイン後は「記録」（幅があれば名前も）
// user-stats.js は netplay-kit の画面側の部品の写し（build-site.mjs が _site/portal/ に置く）。ログインの名前はロビーと同じ
import { currentUser, login, logout, fetchStats, flushResults, pendingResults, resolveStatsUrl } from './user-stats.js';
import { cardBadgeText, nextRecord, offlineHtml, onlineHtml } from './stats-view.js';
import { gameCards, gameIcons, gameNames } from './cards.js';

const $ = (id) => document.getElementById(id);
const account = $('account');
const loginOpen = $('login-open');
const loginDialog = $('login-dialog');
const form = $('login-form');
const nameInput = $('login-name');
const userBox = $('account-user');
const note = $('account-note');
const dialog = $('stats-dialog');
// タブごとの中身。描き方と、ログインしていないときの案内
const panels = [
    { body: $('online-body'), html: onlineHtml, guest: 'ログインすると、自分のオンラインの成績が見られます' },
    { body: $('offline-body'), html: offlineHtml, guest: 'ログインすると、自分のオフライン（CPU・ひとり）の成績が見られます' }
];

const cards = gameCards();
const names = gameNames(cards);
const icons = gameIcons(cards);

let record = null;
let recordUser = ''; // record の持ち主
let loadFailed = false; // 直近の読み直しが失敗して、前の記録を出している

const renderCards = () => {
    for (const li of cards) {
        const badge = li.querySelector('.mine');
        const text = cardBadgeText(record?.games?.[li.dataset.game]);
        badge.textContent = text;
        badge.hidden = !text;
    }
};

const renderAccount = () => {
    const user = currentUser();
    loginOpen.hidden = Boolean(user);
    userBox.hidden = !user;
    $('account-name').textContent = user ? `${user} さん` : '';
    $('account-name').title = user;
    const pending = pendingResults().length;
    const messages = [];
    if (user && !resolveStatsUrl()) messages.push('記録のサーバーがまだ用意されていません');
    if (user && pending > 0) messages.push(`送れていない結果が ${pending} 件あります（つながったら送ります）`);
    if (user && loadFailed) messages.push('記録を読み込めませんでした（前に読んだ記録を表示しています）');
    note.textContent = messages.join('。');
    note.hidden = messages.length === 0;
    if (dialog.open) renderRecords();
};

// 「オンライン」「オフライン」：自分の成績（ログインしているときだけ）
const renderRecords = () => {
    for (const { body, html, guest } of panels) {
        if (!currentUser()) body.innerHTML = `<p class="stats-empty">${guest}</p>`;
        else body.innerHTML = record ? html(record, names, icons) : '<p class="stats-empty">記録を読み込めませんでした</p>';
    }
};

let refreshToken = 0;
const refresh = async () => {
    const token = ++refreshToken;
    const user = currentUser();
    if (!user) {
        record = null;
        recordUser = '';
        loadFailed = false;
    } else {
        await flushResults();
        const fetched = await fetchStats(user);
        // 待っている間に、ログアウト・別の名前でのログイン・もっと新しい読み込みがあったら、この結果は捨てる
        if (token !== refreshToken || user !== currentUser()) return;
        ({ record, user: recordUser } = nextRecord({ record, user: recordUser }, fetched, user));
        loadFailed = fetched === null && record !== null;
    }
    renderCards();
    renderAccount();
    // 遊んだゲームの一覧を、絞り込み（page.js）に知らせる。送れていない結果（待ち行列）も、遊んだものにする
    const played = new Set(Object.keys(record?.games ?? {}).filter((game) => (record.games[game]?.plays ?? 0) > 0));
    const pending = pendingResults();
    for (const result of pending) played.add(result.game);
    // 横並びの欄（page.js・recent.js）に使うもの：
    //   recent：「最近遊んだゲーム」。遊んだ時刻の分かるもの。送れていない結果の at と、サーバーの記録の lastPlayedAt（1.19.0 より前の記録にはない）
    //   plays：「よく遊んでいるゲーム」。ゲームごとの回数（記録の plays＝オンライン・オフライン・以前の記録の合計）
    const recent = [
        ...pending.map(({ game, at }) => ({ game, at })),
        ...Object.entries(record?.games ?? {})
            .filter(([, stats]) => Number.isFinite(stats?.lastPlayedAt))
            .map(([game, stats]) => ({ game, at: stats.lastPlayedAt }))
    ];
    const plays = Object.fromEntries(Object.entries(record?.games ?? {}).map(([game, stats]) => [game, stats?.plays ?? 0]));
    document.dispatchEvent(new CustomEvent('portal-stats', { detail: { games: [...played], recent, plays } }));
};

// ログイン・ログアウトしたら、お気に入り（page.js）にも知らせる（同じタブの localStorage の変更は storage では届かない）
const accountChanged = () => {
    document.dispatchEvent(new CustomEvent('portal-account'));
    return refresh();
};

loginOpen.addEventListener('click', () => {
    nameInput.value = '';
    loginDialog.showModal();
    nameInput.focus();
});
$('login-cancel').addEventListener('click', () => loginDialog.close());
loginDialog.addEventListener('click', (event) => { if (event.target === loginDialog) loginDialog.close(); });

form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!login(nameInput.value)) {
        nameInput.focus();
        return;
    }
    nameInput.value = '';
    loginDialog.close();
    accountChanged();
});

// 設定の「名前を変える」（settings.js）で、ログイン名が新しい名前に変わった：記録・お気に入りを読み直す
document.addEventListener('portal-renamed', accountChanged);

// ログアウトは設定のダイアログ（settings.js）のボタンから行う（右上には置かない）
$('settings-logout').addEventListener('click', () => {
    logout();
    accountChanged();
});

// タブの切り替えと「履歴」（history.js）は、「記録」を開くまで読まない
let historyModule = null;
const loadHistory = () => (historyModule ??= import('./history.js').then(() => true, () => { historyModule = null; return false; }));
// 読み終わる前にタブを押したときは、読み終わってから押し直す
let historyReady = false;
for (const tab of document.querySelectorAll('#stats-dialog [role="tab"]')) {
    tab.addEventListener('click', async () => {
        if (historyReady || !(await loadHistory())) return;
        historyReady = true;
        tab.click();
    });
}

$('stats-open').addEventListener('click', () => {
    loadHistory().then((ok) => { historyReady ||= ok; });
    for (const { body } of panels) body.innerHTML = '<p class="stats-empty">読み込み中…</p>';
    dialog.showModal();
    refresh();
});
$('stats-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });

// ほかのタブ（ゲーム）で名前を変えた・結果がたまったときと、ページに戻ってきたときに読み直す
window.addEventListener('storage', (event) => { if (event.key?.startsWith('netplay.')) refresh(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
window.addEventListener('online', () => refresh());

account.hidden = false;
renderAccount();
refresh();
