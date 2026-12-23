// 入口のページの「記録」の「履歴」タブの表示（文字・HTML・期間の計算・API の呼び出し。画面へのつなぎは history.js）
// 月の一覧（月ごと・ゲームごとの回数）→ 月を押すと日の一覧 → 日を押すと、その日に遊んだ1回ずつ（日時・ゲーム・オンライン／オフライン・勝ち負け・相手）
// API は netplay-kit の stats-handler.js の GET /history/summary（期間ごとの回数。サーバーで数える）と GET /history（1回ずつ、新しい順）
// 月・日の区切りと時刻は日本時間（サーバーの summary と同じ）
import { escapeHtml, gameIconHtml } from './html.js';

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
export const PLAYS_PAGE = 100; // 1日の1回ずつを、1回に読む件数（続きは「もっと見る」）
export const CHIPS_SHOWN = 6;  // 月・日の行に出すゲームの数（残りは「ほか N 本」）

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;
const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

// ===== 期間 =====

// 日本時間の月（'2026-12'）の始めと終わり（ミリ秒。両端を含む）
export function monthRange(month) {
    const [, y, m] = MONTH_PATTERN.exec(month) ?? [];
    if (!y) return null;
    const from = Date.UTC(Number(y), Number(m) - 1, 1) - JST_OFFSET_MS;
    return { from, to: Date.UTC(Number(y), Number(m), 1) - JST_OFFSET_MS - 1 };
}

// 日本時間の日（'2026-12-07'）の始めと終わり
export function dayRange(day) {
    const [, y, m, d] = DAY_PATTERN.exec(day) ?? [];
    if (!y) return null;
    const from = Date.UTC(Number(y), Number(m) - 1, Number(d)) - JST_OFFSET_MS;
    return { from, to: from + 24 * 60 * 60 * 1000 - 1 };
}

export const monthLabel = (month) => {
    const [, y, m] = MONTH_PATTERN.exec(month) ?? [];
    return y ? `${y}年${Number(m)}月` : month;
};

export const dayLabel = (day) => {
    const [, y, m, d] = DAY_PATTERN.exec(day) ?? [];
    if (!y) return day;
    const weekday = WEEKDAYS[new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))).getUTCDay()];
    return `${Number(m)}月${Number(d)}日（${weekday}）`;
};

// 時刻（日本時間の 'HH:MM'）
export const timeLabel = (at) => new Date(at + JST_OFFSET_MS).toISOString().slice(11, 16);

// ===== API =====

const query = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();

export const summaryUrl = (base, { name, by, from, to, mode }) => `${base}/history/summary?${query({ name, by, from, to, mode })}`;
export const historyUrl = (base, { name, from, to, cursor, limit = PLAYS_PAGE }) => `${base}/history?${query({ name, from, to, cursor, limit })}`;

// 読めなければ null（画面は「読み込めませんでした」を出す）
async function getJson(fetchImpl, url) {
    try {
        const response = await fetchImpl(url, { cache: 'no-store' });
        return response.ok ? await response.json() : null;
    } catch {
        return null;
    }
}

export const fetchSummary = (fetchImpl, base, params) => getJson(fetchImpl, summaryUrl(base, params));
export const fetchPlays = (fetchImpl, base, params) => getJson(fetchImpl, historyUrl(base, params));

// ===== 表示 =====

// 期間のゲームごとの回数を、多い順（同じなら名前の順）の [{ game, name, count }] に
export function gameCounts(games = {}, names = {}) {
    return Object.entries(games)
        .map(([game, count]) => ({ game, name: Object.hasOwn(names, game) ? names[game] : game, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ja'));
}

const chipsHtml = (games, names) => {
    const counts = gameCounts(games, names);
    const shown = counts.slice(0, CHIPS_SHOWN).map((g) => `<span class="hist-chip">${escapeHtml(g.name)} <b>${g.count}</b></span>`);
    const rest = counts.length - CHIPS_SHOWN;
    if (rest > 0) shown.push(`<span class="hist-chip more">ほか ${rest} 本</span>`);
    return `<span class="hist-chips">${shown.join('')}</span>`;
};

const backfilledNote = (count, total) => (count > 0 ? `<small class="hist-note">${count === total ? 'すべて' : `うち ${count} 回は`}補った記録</small>` : '');
const BACKFILL_HELP = '<p class="hist-help">「補った記録」は、履歴を残し始める前の回数から作ったものです。日時は正確ではありません</p>';

// オンライン・オフラインの絞り込みのボタン（mode は null・'online'・'offline'）
export const MODE_FILTERS = [[null, 'すべて'], ['online', 'オンライン'], ['offline', 'オフライン']];
export const filterHtml = (mode = null) => `<div class="hist-filter" role="group" aria-label="絞り込み">${MODE_FILTERS.map(([value, label]) => `<button type="button" data-action="mode" data-period="${value ?? ''}" aria-pressed="${value === mode}">${label}</button>`).join('')}</div>`;

// 期間の一覧（月・日の共通）。棒の長さは、いちばん多い期間を 100% にする
const periodListHtml = (periods, names, { action, label }) => {
    const max = Math.max(1, ...periods.map((p) => p.total));
    const rows = periods.map((p) => `<li><button type="button" class="hist-period" data-action="${action}" data-period="${escapeHtml(p.period)}">`
        + `<span class="hist-period-head"><span class="hist-period-name">${escapeHtml(label(p.period))}</span><span class="hist-count">${p.total}回</span></span>`
        + `<span class="hist-bar" aria-hidden="true"><span style="width:${Math.max(2, Math.round((p.total / max) * 100))}%"></span></span>`
        + `${chipsHtml(p.games, names)}${backfilledNote(p.backfilled ?? 0, p.total)}</button></li>`).join('');
    const help = periods.some((p) => p.backfilled > 0) ? BACKFILL_HELP : '';
    return `<ul class="hist-periods">${rows}</ul>${help}`;
};

// 月の一覧
export function monthsHtml(summary, names = {}) {
    const periods = summary?.periods ?? [];
    if (periods.length === 0) return '<p class="stats-empty">まだ履歴はありません。ゲームを最後まで遊ぶと、ここに日付ごとに残ります</p>';
    const total = periods.reduce((sum, p) => sum + p.total, 0);
    return `<p class="stats-total">${periods.length} か月・${total}回。月を押すと、日ごとに見られます</p>`
        + periodListHtml(periods, names, { action: 'month', label: monthLabel });
}

const backHtml = (action, text, period = '') => `<button type="button" class="hist-back" data-action="${action}"${period ? ` data-period="${escapeHtml(period)}"` : ''}>← ${escapeHtml(text)}</button>`;

// 月の中の日の一覧
export function daysHtml(month, summary, names = {}) {
    const periods = summary?.periods ?? [];
    const total = periods.reduce((sum, p) => sum + p.total, 0);
    const head = `<div class="hist-nav">${backHtml('months', '月の一覧')}<h3>${escapeHtml(monthLabel(month))}・${total}回</h3></div>`;
    if (periods.length === 0) return `${head}<p class="stats-empty">この月の履歴はありません</p>`;
    return head + periodListHtml(periods, names, { action: 'day', label: dayLabel });
}

const OUTCOME_TEXT = { win: '勝ち', loss: '負け', draw: '引き分け' };
const COOP_TEXT = { win: 'クリア', loss: '失敗' };

// 1回の結果の文字（協力はクリア・失敗。結果のないものは ―）
export function outcomeText(play) {
    if (!play?.outcome) return '―';
    return (play.coop ? COOP_TEXT[play.outcome] : null) ?? OUTCOME_TEXT[play.outcome] ?? '―';
}

// 相手の文字：人の名前（オンライン）と CPU の数（分かれば）
export function opponentsText(play) {
    const parts = [];
    if (play.opponents?.length) parts.push(play.opponents.join('・'));
    if (play.cpus > 0) parts.push(`CPU ${play.cpus}`);
    return parts.join('・');
}

const playHtml = (play, names, icons) => {
    const game = Object.hasOwn(names, play.game) ? names[play.game] : play.game;
    const opponents = opponentsText(play);
    // 補った記録は、時刻の代わりに印を出す（日時は正確でない）
    const when = play.backfilled
        ? '<span class="hist-time backfilled" title="履歴を残し始める前の回数から作った記録。日時は正確ではありません">補った記録</span>'
        : `<span class="hist-time">${timeLabel(play.at)}</span>`;
    return `<li class="hist-play${play.backfilled ? ' backfilled' : ''}">${when}`
        + `<span class="hist-play-main"><a href="${encodeURIComponent(play.game)}/">${gameIconHtml(icons[play.game])}${escapeHtml(game)}</a>`
        + `<small>${play.mode === 'online' ? 'オンライン' : 'オフライン'}${opponents ? `・相手 ${escapeHtml(opponents)}` : ''}</small></span>`
        + `<span class="hist-outcome ${escapeHtml(play.outcome ?? 'none')}">${outcomeText(play)}</span></li>`;
};

// 1日の1回ずつ（新しい順）。plays はここまでに読んだ全部、more は続きがあるか
export function playsHtml(day, plays, names = {}, { more = false, icons = {} } = {}) {
    const month = day.slice(0, 7);
    const head = `<div class="hist-nav">${backHtml('month', monthLabel(month), month)}<h3>${escapeHtml(dayLabel(day))}・${plays.length}${more ? '+' : ''}回</h3></div>`;
    const moreButton = more ? '<button type="button" class="hist-more" data-action="more">もっと見る</button>' : '';
    if (plays.length === 0) return `${head}<p class="stats-empty">この日の履歴はありません</p>${moreButton}`;
    const help = plays.some((p) => p.backfilled) ? BACKFILL_HELP : '';
    return `${head}<ul class="hist-plays">${plays.map((p) => playHtml(p, names, icons)).join('')}</ul>${moreButton}${help}`;
}
