// 入口のページの「記録」の「オンライン」「オフライン」（どちらも自分の成績）の表示（文字と HTML を作るだけ。画面へのつなぎは stats.js）
// 記録の形は netplay-kit の stats.js の statsFromItem：{ name, games: { <ゲーム>: { online, offline, legacy, plays, wins, losses, draws, vs: [...] } } }
// online・offline は { plays, wins, losses, draws }、legacy は分けられない以前の記録（なければ null）、plays などは3つの合計。vs は人の相手だけ
import { escapeHtml, gameIconHtml } from './html.js';

// 勝ち負けの短い文字：「2勝1敗」「1分」を足す。勝ち負けのないゲーム（回数だけ）は空
export function winLossText({ wins = 0, losses = 0, draws = 0 }) {
    if (wins + losses + draws === 0) return '';
    return `${wins}勝${losses}敗${draws ? `${draws}分` : ''}`;
}

// 「以前の記録」の行：遊んでいなければ空。カードに添える回数と同じ書き方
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

// 遊んだゲームを、回数の多い順に並べる（同じなら名前の順）
export function sortedGames(record, names = {}) {
    return Object.entries(record?.games ?? {})
        .filter(([, stats]) => stats.plays > 0)
        .map(([game, stats]) => ({ game, name: Object.hasOwn(names, game) ? names[game] : game, ...stats }))
        .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name, 'ja'));
}

const addUp = (sum, part) => ({
    plays: sum.plays + part.plays, wins: sum.wins + part.wins, losses: sum.losses + part.losses, draws: sum.draws + part.draws
});

// ゲームごとの回数の表。part は 'online' か 'offline'。extra はゲーム名の下に添える文字（なければ空）
function partTable(record, part, names, icons, { keep = () => false, extra = () => '' } = {}) {
    const games = sortedGames(record, names)
        .map((g) => ({ ...g, ...(g[part] ?? { plays: 0, wins: 0, losses: 0, draws: 0 }) }))
        .filter((g) => g.plays > 0 || keep(g))
        .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name, 'ja'));
    if (games.length === 0) return '';
    const total = games.reduce(addUp, { plays: 0, wins: 0, losses: 0, draws: 0 });
    const rows = games.map((g) => {
        const note = extra(g);
        return `<tr><th scope="row"><a href="${encodeURIComponent(g.game)}/">${gameIconHtml(icons[g.game])}${escapeHtml(g.name)}</a>${note ? `<small>${escapeHtml(note)}</small>` : ''}</th>`
            + `<td>${g.plays}</td><td>${g.wins}</td><td>${g.losses}</td><td>${g.draws}</td></tr>`;
    }).join('');
    return `<p class="stats-total">${games.length} 本・${total.plays}回（${winLossText(total) || '勝ち負けなし'}）</p>`
        + '<table class="stats-table"><thead><tr><th scope="col">ゲーム</th><th scope="col">回数</th><th scope="col">勝ち</th><th scope="col">負け</th><th scope="col">引分</th></tr></thead>'
        + `<tbody>${rows}</tbody></table>`;
}

// 「オンライン」の中身の HTML：自分の、友だちなどとのオンライン対戦のゲームごとの回数・勝ち・負け・引き分け
export function onlineHtml(record, names = {}, icons = {}) {
    return partTable(record, 'online', names, icons)
        || '<p class="stats-empty">まだオンラインの記録はありません。オンラインで最後まで遊ぶと、ここに数が出ます</p>';
}

// 「オフライン」の中身の HTML：自分の、CPU・ひとり用などのゲームごとの回数・勝ち・負け・引き分け
// 分ける前の記録（legacy）が残っていれば「以前の記録」として小さく添える
export function offlineHtml(record, names = {}, icons = {}) {
    return partTable(record, 'offline', names, icons, { keep: (g) => g.legacy?.plays > 0, extra: (g) => partText('以前の記録', g.legacy) })
        || '<p class="stats-empty">まだオフラインの記録はありません。CPU やひとりで最後まで遊ぶと、ここに数が出ます</p>';
}

// 記録を読み直したあとに、画面に使う記録。読めなかった（fetched が null）ときは、同じ人の読めていた記録を残す
// state：{ user, record }（前に使っていた記録と、その人）
export function nextRecord(state, fetched, user) {
    return { user, record: fetched ?? (state.user === user ? state.record : null) };
}
