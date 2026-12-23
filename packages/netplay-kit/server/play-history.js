/**
 * 遊んだ履歴（1回遊ぶごとに1件。いつ・どのゲームを・どれだけ遊んだかを、あとから見返すため。1.20.0〜。docs/user-stats.md）
 *
 * 記録（stats.js の数）を足したのと同じところで書く。同じ記録（id）は数と同じく2回目から書かない
 * （数を足せたときだけ書くので、端末の送り直し・オンラインの保存のやり直しでは増えない）。書けなくても数は失わない
 *
 * 保存の形（DynamoDB の履歴のテーブル。pk と sk の2つのキー。消えない）：
 *   pk  USER#<名前のキー>                         （記録のテーブルと同じ）
 *   sk  <受け付けた時刻のミリ秒、13桁>#<ゲーム>#<記録の id から作った短い id>
 *       時刻の順に並ぶので、新しい順・期間で引ける。同じ記録は同じ sk になる
 *   at        受け付けた時刻（サーバーの時計、ミリ秒）
 *   game      ゲーム
 *   mode      'online' | 'offline'
 *   outcome   'win' | 'loss' | 'draw' | null（回数だけ）。協力のゲームは coop: true で、win＝クリア・loss＝失敗
 *   opponents 人の相手の名前の一覧（オンラインだけ。CPU は入れない）
 *   players   席の数（分かれば）、cpus CPU の席の数（分かれば）
 *   rid       記録の id（調べるため）
 *   backfilled true：以前の数から補った記録（時刻は正確でない）
 */

import { createHash } from 'node:crypto';
import { isGameName } from './game-name.js';
import { nameKey, normalizeName } from './stats.js';

export const HISTORY_PAGE_LIMIT = 50;      // GET /history の1回の既定の件数
export const HISTORY_MAX_LIMIT = 200;      // 1回に返す件数の上限
export const MAX_TIME = 9_999_999_999_999; // 13桁に収まる時刻（2286年まで）
export const PERIODS = ['month', 'day'];
export const MODES = ['online', 'offline'];
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;  // 月・日の区切りは日本時間（遊ぶ人は日本にいる）

// sk の時刻の部分（13桁にそろえて、文字の順と時刻の順を同じにする）
export const timeKey = (at) => String(Math.max(0, Math.min(MAX_TIME, Math.floor(at)))).padStart(13, '0');

// 記録の id から、sk に入れる短い id（同じ記録なら同じ）
export const shortId = (id) => createHash('sha1').update(String(id)).digest('hex').slice(0, 10);

export const historySortKey = (at, game, id) => `${timeKey(at)}#${game}#${shortId(id)}`;

const SORT_KEY_PATTERN = /^\d{13}#[a-z0-9-]{1,64}#[0-9a-z]{1,40}$/;

// 記録（stats.js の matchRecord・stats-handler.js の localRecord の形）から、利用者ごとの履歴の項目を作る
// 同じ人が2席にいても1件（最初の席の結果）。[{ key, item }]（item に pk はない。保存先が付ける）
export function historyItemsOf(record) {
    const at = Number.isFinite(record.at) ? record.at : Date.now();
    const users = new Map();
    for (const entry of record.entries ?? []) {
        const key = nameKey(entry.name);
        if (!key || users.has(key)) continue;
        const opponents = [...new Set((entry.vs ?? []).filter((o) => !o.cpu).map((o) => normalizeName(o.name)).filter(Boolean))];
        const item = {
            sk: historySortKey(at, record.game, record.id),
            at,
            game: record.game,
            mode: entry.online ? 'online' : 'offline',
            outcome: entry.outcome ?? null,
            opponents,
            rid: String(record.id)
        };
        if (entry.coop) item.coop = true;
        if (Number.isInteger(record.players)) item.players = record.players;
        if (Number.isInteger(record.cpus)) item.cpus = record.cpus;
        users.set(key, { key, name: normalizeName(entry.name), item });
    }
    return [...users.values()];
}

// 保存した項目を、画面に返す形にする（pk・rid は返さない）
export function historyEntry(item) {
    const entry = {
        at: Number(item.at),
        game: item.game,
        mode: item.mode === 'online' ? 'online' : 'offline',
        outcome: ['win', 'loss', 'draw'].includes(item.outcome) ? item.outcome : null,
        opponents: Array.isArray(item.opponents) ? item.opponents.map(String) : []
    };
    if (item.coop) entry.coop = true;
    for (const field of ['players', 'cpus']) {
        if (item[field] !== undefined && item[field] !== null && Number.isInteger(Number(item[field]))) entry[field] = Number(item[field]);
    }
    if (item.backfilled) entry.backfilled = true;
    return entry;
}

// ===== 問い合わせ =====

// 続きの印：最後に返した項目の sk を base64url にしたもの
export const encodeCursor = (sk) => Buffer.from(sk, 'utf8').toString('base64url');
export function decodeCursor(cursor) {
    if (typeof cursor !== 'string' || cursor.length === 0 || cursor.length > 120 || !/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
    const sk = Buffer.from(cursor, 'base64url').toString('utf8');
    return SORT_KEY_PATTERN.test(sk) ? sk : null;
}

const parseTime = (value, fallback) => {
    if (value === undefined || value === null || value === '') return fallback;
    if (!/^\d{1,13}$/.test(String(value))) return null;
    return Number(value);
};

// GET /history・GET /history/summary の問い合わせを確かめる。形が違えば理由の文字
//   name（必須）、from・to（ミリ秒。省けば全部）、cursor（続き）、limit（1〜200）、by（month・day。summary だけ）、mode（online・offline。summary だけ。省けば両方）
export function parseHistoryQuery(query = {}, { summary = false } = {}) {
    const name = query.name ?? '';
    if (!nameKey(name)) return '名前がありません';
    const from = parseTime(query.from, 0);
    const to = parseTime(query.to, MAX_TIME);
    if (from === null || to === null) return '期間の形が違います';
    if (from > to) return '期間の始めが終わりより後です';
    if (summary) {
        const by = query.by ?? 'month';
        if (!PERIODS.includes(by)) return 'by は month か day です';
        const mode = query.mode ?? null;
        if (mode !== null && mode !== '' && !MODES.includes(mode)) return 'mode は online か offline です';
        return { name, from, to, by, mode: mode || null };
    }
    let limit = HISTORY_PAGE_LIMIT;
    if (query.limit !== undefined && query.limit !== '') {
        if (!/^\d{1,3}$/.test(String(query.limit))) return 'limit の形が違います';
        limit = Number(query.limit);
        if (limit < 1 || limit > HISTORY_MAX_LIMIT) return `limit は 1〜${HISTORY_MAX_LIMIT} です`;
    }
    let cursor = null;
    if (query.cursor !== undefined && query.cursor !== '') {
        cursor = decodeCursor(query.cursor);
        if (!cursor) return 'cursor の形が違います';
    }
    return { name, from, to, limit, cursor };
}

// sk の範囲（両端を含む）。from の時刻ちょうどから、to の時刻ちょうどまで
export const sortKeyRange = (from, to) => ({ low: timeKey(from), high: `${timeKey(to)}#￿` });

// 日本時間の月（'2026-12'）・日（'2026-12-07'）
export function periodOf(at, by) {
    const date = new Date(at + JST_OFFSET_MS).toISOString();
    return by === 'day' ? date.slice(0, 10) : date.slice(0, 7);
}

// 項目（{ at, game, backfilled, mode }）を、期間ごと・ゲームごとの回数にまとめる。mode を渡せば、そのモードだけ。新しい期間から
//   [{ period, total, backfilled, games: { <ゲーム>: 回数 } }]
export function summarize(items, by, mode = null) {
    const periods = new Map();
    for (const item of items) {
        if (mode && (item.mode === 'online' ? 'online' : 'offline') !== mode) continue;
        const at = Number(item.at);
        if (!Number.isFinite(at) || !isGameName(item.game)) continue;
        const period = periodOf(at, by);
        const bucket = periods.get(period) ?? { period, total: 0, backfilled: 0, games: {} };
        bucket.total += 1;
        if (item.backfilled) bucket.backfilled += 1;
        bucket.games[item.game] = (Object.hasOwn(bucket.games, item.game) ? bucket.games[item.game] : 0) + 1;
        periods.set(period, bucket);
    }
    return [...periods.values()].sort((a, b) => (a.period < b.period ? 1 : a.period > b.period ? -1 : 0));
}

// メモリの保存先の問い合わせ（DynamoDB の Query と同じ並び・続きの印）。items は sk の順でなくてよい
export function pageOf(items, { from, to, limit, cursor }) {
    const { low, high } = sortKeyRange(from, to);
    const sorted = items
        .filter((item) => item.sk >= low && item.sk <= high && (!cursor || item.sk < cursor))
        .sort((a, b) => (a.sk < b.sk ? 1 : -1));
    const page = sorted.slice(0, limit);
    const next = sorted.length > limit ? encodeCursor(page[page.length - 1].sk) : null;
    return { items: page.map(historyEntry), cursor: next };
}
