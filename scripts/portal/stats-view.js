// 入口のページの「記録」の「オフライン」（自分の成績）と「オンライン」（みんなの順位）の表示（文字と HTML を作るだけ。画面へのつなぎは stats.js）
// 記録の形は netplay-kit の stats.js の statsFromItem：{ name, games: { <ゲーム>: { online, offline, legacy, plays, wins, losses, draws, vs: [...] } } }
// online・offline は { plays, wins, losses, draws }、legacy は分けられない以前の記録（なければ null）、plays などは3つの合計。vs は人の相手だけ
import { escapeHtml, gameIconHtml } from './html.js';

// 勝ち負けの短い文字：「2勝1敗」「1分」を足す。勝ち負けのないゲーム（回数だけ）は空
export function winLossText({ wins = 0, losses = 0, draws = 0 }) {
    if (wins + losses + draws === 0) return '';
    return `${wins}勝${losses}敗${draws ? `${draws}分` : ''}`;
}

// 「オンライン」「オフライン」「以前の記録」の行：遊んでいなければ空。カードに添える回数と同じ書き方
const partText = (label, part) => {
    const text = cardBadgeText(part);
    return text ? `${label} ${text}` : '';
};

// カードに添える回数（合計。オンライン・オフライン・以前の記録をすべて足したもの）：「3回・2勝1敗」。遊んでいなければ空
export function cardBadgeText(stats) {
    if (!stats?.plays) return '';
    const record = winLossText(stats);
    return record ? `${stats.plays}回・${record}` : `${stats.plays}回`;
}

// 「オンライン」のゲームの選び：{ game, label }。記録があれば、遊んだことのあるゲームだけを、回数の多い順（同じなら名前の順）。
// 記録がない（ログインしていない・読み込めなかった）ときは、すべてのゲームを名前の順（遊んだかどうか分からないので）
export function onlineGameChoices(record, names = {}) {
    if (!record?.games) {
        return Object.entries(names).sort((a, b) => a[1].localeCompare(b[1], 'ja')).map(([game, name]) => ({ game, label: name }));
    }
    return sortedGames(record, names).map(({ game, name, plays }) => ({ game, label: `${name}（${plays}回）` }));
}

// 遊んだゲームを、回数の多い順に並べる（同じなら名前の順）
export function sortedGames(record, names = {}) {
    return Object.entries(record?.games ?? {})
        .filter(([, stats]) => stats.plays > 0)
        .map(([game, stats]) => ({ game, name: names[game] ?? game, ...stats }))
        .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name, 'ja'));
}

const addUp = (sum, part) => ({
    plays: sum.plays + part.plays, wins: sum.wins + part.wins, losses: sum.losses + part.losses, draws: sum.draws + part.draws
});

// 「オフライン」の中身の HTML：自分の、CPU・ひとり用などのゲームごとの回数・勝ち・負け・引き分け
// オンラインは「オンライン」のタブ（みんなの順位）に出す。分ける前の記録（legacy）が残っていれば「以前の記録」として小さく添える
export function statsHtml(record, names = {}, icons = {}) {
    const games = sortedGames(record, names)
        .map((g) => ({ ...g, ...(g.offline ?? { plays: 0, wins: 0, losses: 0, draws: 0 }) }))
        .filter((g) => g.plays > 0 || g.legacy?.plays > 0)
        .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name, 'ja'));
    if (games.length === 0) return '<p class="stats-empty">まだオフラインの記録はありません。CPU やひとりで最後まで遊ぶと、ここに数が出ます</p>';
    const total = games.reduce(addUp, { plays: 0, wins: 0, losses: 0, draws: 0 });
    const rows = games.map((g) => {
        const legacy = partText('以前の記録', g.legacy);
        return `<tr><th scope="row"><a href="${encodeURIComponent(g.game)}/">${gameIconHtml(icons[g.game])}${escapeHtml(g.name)}</a>${legacy ? `<small>${escapeHtml(legacy)}</small>` : ''}</th>`
            + `<td>${g.plays}</td><td>${g.wins}</td><td>${g.losses}</td><td>${g.draws}</td></tr>`;
    }).join('');
    return `<p class="stats-total">${games.length} 本・${total.plays}回（${winLossText(total) || '勝ち負けなし'}）</p>`
        + '<table class="stats-table"><thead><tr><th scope="col">ゲーム</th><th scope="col">回数</th><th scope="col">勝ち</th><th scope="col">負け</th><th scope="col">引分</th></tr></thead>'
        + `<tbody>${rows}</tbody></table>`;
}

// ===== オンライン：みんなの順位（GET /stats/online。ログインに関係なく同じ） =====

export const ONLINE_LIMIT = 30;
export const onlineUrl = (base, { game = '', limit = ONLINE_LIMIT } = {}) => `${base}/stats/online?${new URLSearchParams({ ...(game ? { game } : {}), limit: String(limit) })}`;

// 読めなければ null（画面は「読み込めませんでした」を出す）
export async function fetchOnline(fetchImpl, base, params) {
    try {
        const response = await fetchImpl(onlineUrl(base, params));
        return response.ok ? await response.json() : null;
    } catch {
        return null;
    }
}

// 名前の比べ方は、サーバーの nameKey と同じ（英字の大文字・小文字は同じ人）
const sameName = (a, b) => Boolean(a) && String(a).normalize('NFKC').trim().toLowerCase() === String(b).normalize('NFKC').trim().toLowerCase();

// 順位の表の HTML。data は { game, total, users: [{ name, plays, wins, losses, draws }], partial }、me はログインしている名前（なければ空）
// 順位は勝ち・負けが同じなら同じ順位。自分の行は目立たせる
export function onlineHtml(data, { me = '', gameName = '' } = {}) {
    const users = data?.users ?? [];
    const scope = gameName ? `「${escapeHtml(gameName)}」` : 'すべてのゲーム';
    if (users.length === 0) return `<p class="stats-empty">${scope}では、まだオンラインで遊んだ人がいません。友だちとオンラインで遊ぶと、ここに順位が出ます</p>`;
    let rank = 0;
    const rows = users.map((u, index) => {
        const before = users[index - 1];
        if (!before || before.wins !== u.wins || before.losses !== u.losses) rank = index + 1;
        const mine = sameName(me, u.name);
        return `<tr${mine ? ' class="me"' : ''}><td class="rank">${rank}</td><th scope="row">${escapeHtml(u.name)}${mine ? '<span class="rank-me">あなた</span>' : ''}</th>`
            + `<td>${u.wins}</td><td>${u.losses}</td><td>${u.draws}</td><td>${u.plays}</td></tr>`;
    }).join('');
    const shown = data.total > users.length ? `（上位 ${users.length} 人）` : '';
    const partial = data.partial ? '<p class="hist-help">人が多いため、一部の人の分だけを数えています</p>' : '';
    return `<p class="stats-total">${scope}・オンラインで遊んだ人 ${data.total ?? users.length} 人${shown}。勝ちの多い順</p>`
        + '<table class="stats-table rank-table"><thead><tr><th scope="col">順位</th><th scope="col">名前</th><th scope="col">勝ち</th><th scope="col">負け</th><th scope="col">引分</th><th scope="col">回数</th></tr></thead>'
        + `<tbody>${rows}</tbody></table>${partial}`;
}

// 順位の表の下：ログインしている人自身の、ゲームごとのオンラインの成績（回数の多い順）。記録がない・オンラインで遊んでいなければ空
export function onlineMineHtml(record, names = {}, icons = {}) {
    const games = sortedGames(record, names)
        .map((g) => ({ ...g, ...(g.online ?? { plays: 0, wins: 0, losses: 0, draws: 0 }) }))
        .filter((g) => g.plays > 0)
        .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name, 'ja'));
    if (games.length === 0) return '';
    const rows = games.map((g) => `<tr><th scope="row"><a href="${encodeURIComponent(g.game)}/">${gameIconHtml(icons[g.game])}${escapeHtml(g.name)}</a></th>`
        + `<td>${g.plays}</td><td>${g.wins}</td><td>${g.losses}</td><td>${g.draws}</td></tr>`).join('');
    return '<h3 class="stats-sub">あなたのゲームごとの成績（オンライン）</h3>'
        + '<table class="stats-table"><thead><tr><th scope="col">ゲーム</th><th scope="col">回数</th><th scope="col">勝ち</th><th scope="col">負け</th><th scope="col">引分</th></tr></thead>'
        + `<tbody>${rows}</tbody></table>`;
}

// 記録を読み直したあとに、画面に使う記録。読めなかった（fetched が null）ときは、同じ人の読めていた記録を残す
// state：{ user, record }（前に使っていた記録と、その人）
export function nextRecord(state, fetched, user) {
    return { user, record: fetched ?? (state.user === user ? state.record : null) };
}
