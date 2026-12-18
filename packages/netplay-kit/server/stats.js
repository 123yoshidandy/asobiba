/**
 * 利用者ごとの記録（回数・勝ち・負け・引き分け、オンラインの相手ごとの勝ち負け）
 * ログインは名前だけ（個人で使う前提。同じ名前ならほかの端末からも同じ記録になる）
 *
 * - オンライン対戦：部屋の処理（RoomService の onMatchEnd）が、対戦の終わりに全員の分をサーバーで記録する
 *   結果はゲームの定義の result(game, room) があればそれ、なければ game の決まった形の項目から取り出す（resultOf）
 * - ローカル対戦（CPU・ひとり）：画面の user-stats.js が POST /results で送る（stats-handler.js）
 *
 * 保存の形（DynamoStatsStore と MemoryStatsStore で同じ）：利用者ごとに1つの項目に、数えるものを平らな名前で持つ
 *   on|<ゲーム>|<p w l d>    オンライン対戦の 回数・勝ち・負け・引き分け
 *   off|<ゲーム>|<p w l d>   オフライン（ローカルの CPU・ひとり）の 回数・勝ち・負け・引き分け
 *   v|<ゲーム>|h|<相手の名前>|<p w l d>   オンラインの、人の相手ごと（CPU の相手は残さない）
 *   t|<ゲーム>   最後に遊んだ時刻（ミリ秒。結果を受け付けたときのサーバーの時計。1.19.0〜。それより前の記録にはない）
 *   以前の記録（オンラインとオフラインを分ける前）：p|<ゲーム>・w|・l|・d|・o|（そのうちオンライン）。もう足さない
 *   どちらか分けられないので、そのまま legacy として返す。以前の v|<ゲーム>|c|… は、もう足さず、返さない
 *   favorites   入口のページのお気に入りのゲーム（名前の一覧。並びはゲームの名前の順）
 * 平らにしておくと、DynamoDB の ADD で読まずに足せる（入れ子の map は、親がないと ADD できない）
 * 1回ずつの遊んだ履歴（いつ・どのゲーム）は、別のテーブルに残す（play-history.js。1.20.0〜）
 */

import { isGameName } from './game-name.js';
import { historyItemsOf, pageOf, sortKeyRange, summarize } from './play-history.js';
import { claimRateInMemory } from './rate-limit.js';

export const MAX_NAME_LENGTH = 12;          // ロビーの名前と同じ長さ
export const OUTCOMES = ['win', 'loss', 'draw'];
// 名前を入れなかったときにロビーが付ける名前は、誰の記録でもないので数えない
const PLACEHOLDER_NAMES = ['プレイヤー', '観戦者'];
const SEP = '|';

// 名前を揃える：全角・半角を揃え（NFKC）、制御文字と区切りの | を除き、前後の空白を取り、12文字まで
export function normalizeName(name) {
    return String(name ?? '').normalize('NFKC')
        .replace(/[\u0000-\u001f\u007f|]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, MAX_NAME_LENGTH)
        .trim();
}

// 記録を引くキー：英字の大文字・小文字は区別しない（スマホの自動の大文字で別人にならないように）
export function nameKey(name) {
    const normalized = normalizeName(name);
    if (!normalized || PLACEHOLDER_NAMES.includes(normalized)) return '';
    return normalized.toLowerCase();
}

// ===== お気に入り =====

export const MAX_FAVORITES = 300; // ゲームの数（いま 124 本）より多めに

// お気に入りの一覧を揃える（重なりを除き、名前の順）。配列でない・ゲームの名前でないものがある・多すぎるなら null
export function normalizeFavorites(games) {
    if (!Array.isArray(games) || games.length > MAX_FAVORITES || !games.every(isGameName)) return null;
    return [...new Set(games)].sort();
}

// 保存した項目のお気に入り（形が違えば空）
export const favoritesFromItem = (item) => normalizeFavorites(item?.favorites) ?? [];

// ===== 結果の取り出し =====

const isSeat = (value, count) => Number.isInteger(value) && value >= 0 && value < count;
const call = (value, game) => (typeof value === 'function' ? value.call(game) : value);

// 勝った席の一覧 → 席ごとの順位（勝ちは1、ほかは2）
const ranksFromWinners = (winners, count) => {
    if (!Array.isArray(winners) || winners.length === 0 || !winners.every(seat => isSeat(seat, count))) return null;
    return Array.from({ length: count }, (_, seat) => (winners.includes(seat) ? 1 : 2));
};

// [{ seat, rank }] → 席ごとの順位（全員の分がそろっているときだけ）
const ranksFromStandings = (standings, count) => {
    if (!Array.isArray(standings) || standings.length !== count) return null;
    const ranks = Array(count).fill(null);
    for (const entry of standings) {
        if (!isSeat(entry?.seat, count) || !Number.isFinite(entry?.rank)) return null;
        ranks[entry.seat] = entry.rank;
    }
    return ranks.every(rank => rank !== null) ? ranks : null;
};

// 定義の result(game, room) が返す形を、席ごとの順位か協力の結果にそろえる（読めなければ null）
//   { winners: [席…] } / { ranks: [席ごとの順位] } / { draw: true } / { coop: true, won: true|false } / null
export function normalizeResult(result, count) {
    if (!result || typeof result !== 'object') return null;
    if (result.coop) return { coop: true, won: Boolean(result.won) };
    if (result.draw) return { ranks: Array(count).fill(1) };
    if (Array.isArray(result.ranks) && result.ranks.length === count && result.ranks.every(Number.isFinite)) return { ranks: [...result.ranks] };
    const ranks = ranksFromWinners(result.winners, count);
    return ranks ? { ranks } : null;
}

// 終わったゲームから、結果を取り出す。定義の result があればそれだけを使う
// なければ、多くのゲームが持つ形を順に試す（どれにも当たらなければ null：回数だけを数える）
//   game.result.standings（[{ seat, rank }]）/ game.result.winners / game.ranking（[{ seat, rank }]。関数でもよい）
//   game.winners（席の配列。関数でもよい）/ game.winner（席の番号。関数でもよい）
export function resultOf(definition, game, room) {
    const count = room.players.length;
    if (typeof definition?.result === 'function') return normalizeResult(definition.result(game, room), count);
    if (!game || typeof game !== 'object') return null;
    const candidates = [
        () => ranksFromStandings(game.result?.standings, count),
        () => ranksFromWinners(game.result?.winners, count),
        () => ranksFromStandings(call(game.ranking, game), count),
        () => ranksFromWinners(call(game.winners, game), count),
        () => {
            const winner = call(game.winner, game);
            return isSeat(winner, count) ? ranksFromWinners([winner], count) : null;
        }
    ];
    for (const candidate of candidates) {
        try {
            const ranks = candidate();
            if (ranks) return { ranks };
        } catch {
            // 形が違えば次を試す
        }
    }
    return null;
}

// 順位どうしを比べた勝ち負け（小さいほうが上）
const compare = (mine, theirs) => (mine < theirs ? 'win' : mine > theirs ? 'loss' : 'draw');

// 席ごとの順位から、その席の結果：全員が同じなら引き分け、いちばん上なら勝ち（同点の勝ちも勝ち）、ほかは負け
export function outcomeOf(ranks, seat) {
    const best = Math.min(...ranks);
    if (ranks.every(rank => rank === best)) return 'draw';
    return ranks[seat] === best ? 'win' : 'loss';
}

// オンライン対戦の終わりに、記録する中身を作る（人の席だけ。名前のない席は数えない）
// 対戦の途中で抜けた席（left）は、記録の対象外（回数・勝ち負け・順位も付けず、相手ごとの記録にも入れない）。CPU が引き継いだ席もこれ
// 同じ部屋の同じ対戦は、id が同じになる（二重に数えない）
export function matchRecord({ gameName, room, result, now = Date.now() }) {
    const players = room.players;
    const entries = [];
    players.forEach((player, seat) => {
        if (player.isCPU || player.left || !nameKey(player.name)) return;
        const outcome = result?.coop ? (result.won ? 'win' : 'loss') : result?.ranks ? outcomeOf(result.ranks, seat) : null;
        // 協力のゲームは、相手がいないので相手ごとの記録を残さない。CPU の相手も残さない（人の相手だけ）
        const vs = result?.coop ? [] : players
            .map((other, index) => ({ other, index }))
            .filter(({ other, index }) => index !== seat && !other.isCPU && !other.left)
            .map(({ other, index }) => ({
                name: normalizeName(other.name) || 'プレイヤー',
                cpu: false,
                outcome: result?.ranks ? compare(result.ranks[seat], result.ranks[index]) : null
            }));
        const entry = { name: normalizeName(player.name), outcome, online: true, vs };
        if (result?.coop) entry.coop = true; // 履歴（play-history.js）で、勝ち負けでなくクリア・失敗として見せる
        entries.push(entry);
    });
    // players・cpus は履歴（play-history.js）に残す席の数（数の記録には使わない）
    return {
        id: `online:${gameName}:${room.code}:${room.createdAt ?? 0}:${room.matchId}`, game: gameName, at: now, entries,
        players: players.length, cpus: players.filter((player) => player.isCPU).length
    };
}

// RoomService の onMatchEnd に渡す関数を作る。記録に失敗しても、対戦の処理は止めない（ログに1行残す）
export function createMatchRecorder({ gameName, definition, store, now = () => Date.now(), log = (entry) => console.log(JSON.stringify(entry)) }) {
    return async ({ room, game }) => {
        try {
            const record = matchRecord({ gameName, room, result: resultOf(definition, game, room), now: now() });
            if (record.entries.length > 0) await store.record(record);
        } catch (error) {
            log({ event: 'stats_failed', game: gameName, room: room.code, matchId: room.matchId, error: error.name, message: error.message });
        }
    };
}

// ===== 保存の形 =====

const OUTCOME_LETTER = { win: 'w', loss: 'l', draw: 'd' };
const LETTER_FIELD = { p: 'plays', w: 'wins', l: 'losses', d: 'draws' };
const LEGACY_LETTER_FIELD = { ...LETTER_FIELD, o: 'online' };

// 最後に遊んだ時刻を持つ名前（t|<ゲーム>）。数ではないので ADD せず、新しいほうで置き換える
export const lastPlayedAttribute = (game) => ['t', game].join(SEP);

// 1人分の記録（entry）を、足す数の名前と数（{ 'on|azul|p': 1, … }）にする。同じ人が2つあれば足し合わせる
export function countersOf(game, entries) {
    const counters = {};
    const add = (key) => { counters[key] = (counters[key] ?? 0) + 1; };
    for (const entry of entries) {
        const mode = entry.online ? 'on' : 'off';
        add([mode, game, 'p'].join(SEP));
        if (OUTCOME_LETTER[entry.outcome]) add([mode, game, OUTCOME_LETTER[entry.outcome]].join(SEP));
        for (const opponent of entry.vs ?? []) {
            if (opponent.cpu) continue; // CPU の相手ごとの記録は残さない（回数・勝ち負けは上で数える）
            const base = ['v', game, 'h', normalizeName(opponent.name)].join(SEP);
            add(`${base}${SEP}p`);
            if (OUTCOME_LETTER[opponent.outcome]) add(`${base}${SEP}${OUTCOME_LETTER[opponent.outcome]}`);
        }
    }
    return counters;
}

// 記録を利用者ごとにまとめる（同じ名前が2席にいても1つにする）→ [{ key, name, counters }]
export function groupByUser(record) {
    const users = new Map();
    for (const entry of record.entries) {
        const key = nameKey(entry.name);
        if (!key) continue;
        if (!users.has(key)) users.set(key, { key, name: normalizeName(entry.name), entries: [] });
        users.get(key).entries.push(entry);
    }
    return [...users.values()].map(({ key, name, entries }) => ({ key, name, counters: countersOf(record.game, entries) }));
}

// 保存した項目（平らな数）を、画面に返す形にする
//   { name, games: { azul: {
//       online:  { plays, wins, losses, draws },          オンライン対戦
//       offline: { plays, wins, losses, draws },          オフライン（ローカルの CPU・ひとり）
//       legacy:  { plays, wins, losses, draws, online } | null   以前の記録（分けられない）。0 なら null
//       plays, wins, losses, draws,                       合計（online + offline + legacy）。古い画面のため残す（以前の online の数は、online の中の plays になった）
//       vs: [{ name, cpu: false, plays, wins, losses, draws }]   オンラインの、人の相手ごと
//       lastPlayedAt: ミリ秒 | null                       最後に遊んだ時刻（1.19.0 より前に遊んだだけのゲームは null）
//   } } }
export function statsFromItem(item, fallbackName = '') {
    const games = {};
    const blank = () => ({ plays: 0, wins: 0, losses: 0, draws: 0 });
    const gameOf = (name) => (games[name] ??= { online: blank(), offline: blank(), legacy: { ...blank(), online: 0 }, vs: [], lastPlayedAt: null });
    const opponents = new Map();
    for (const [attribute, value] of Object.entries(item ?? {})) {
        const parts = attribute.split(SEP);
        const count = Number(value);
        if (!Number.isFinite(count)) continue;
        if (parts.length === 2 && parts[0] === 't' && isGameName(parts[1])) {
            if (count > 0) gameOf(parts[1]).lastPlayedAt = count;
        } else if (parts.length === 2 && LEGACY_LETTER_FIELD[parts[0]] && isGameName(parts[1])) {
            gameOf(parts[1]).legacy[LEGACY_LETTER_FIELD[parts[0]]] = count;
        } else if (parts.length === 3 && (parts[0] === 'on' || parts[0] === 'off') && LETTER_FIELD[parts[2]] && isGameName(parts[1])) {
            gameOf(parts[1])[parts[0] === 'on' ? 'online' : 'offline'][LETTER_FIELD[parts[2]]] = count;
        } else if (parts.length === 5 && parts[0] === 'v' && parts[2] === 'h' && isGameName(parts[1]) && LETTER_FIELD[parts[4]]) {
            const id = parts.slice(1, 4).join(SEP);
            if (!opponents.has(id)) {
                const opponent = { name: parts[3], cpu: false, ...blank() };
                opponents.set(id, opponent);
                gameOf(parts[1]).vs.push(opponent);
            }
            opponents.get(id)[LETTER_FIELD[parts[4]]] = count;
        }
    }
    for (const stats of Object.values(games)) {
        const { online, offline, legacy } = stats;
        for (const field of Object.values(LETTER_FIELD)) stats[field] = online[field] + offline[field] + legacy[field];
        if (Object.values(legacy).every(count => count === 0)) stats.legacy = null;
        stats.vs.sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name));
    }
    return { name: item?.name ?? fallbackName, games };
}

// ===== オンラインの、みんなの順位（GET /stats/online。ログインに関係なく、誰でも読める） =====

export const ONLINE_RANK_LIMIT = 30;      // 返す人数の既定
export const ONLINE_RANK_MAX_LIMIT = 100; // 返す人数の上限

// 利用者ごとの保存した項目（USER#）から、オンラインの数だけを取り出す。メールなどは持たない（名前と数だけ）
//   [{ name, games: { <ゲーム>: { plays, wins, losses, draws } } }]（オンラインで遊んだ人だけ）
export function onlineTotalsFromItems(items) {
    const users = [];
    for (const item of items) {
        const name = normalizeName(item?.name);
        if (!nameKey(name)) continue;
        const games = {};
        for (const [attribute, value] of Object.entries(item)) {
            const parts = attribute.split(SEP);
            const count = Number(value);
            if (parts.length !== 3 || parts[0] !== 'on' || !LETTER_FIELD[parts[2]] || !isGameName(parts[1]) || !Number.isFinite(count)) continue;
            (games[parts[1]] ??= { plays: 0, wins: 0, losses: 0, draws: 0 })[LETTER_FIELD[parts[2]]] = count;
        }
        if (Object.values(games).some((stats) => stats.plays > 0)) users.push({ name, games });
    }
    return users;
}

// 順位：勝ちの多い順（同じなら負けの少ない順、名前の順）。game を渡せばそのゲームだけ、なければ全ゲームの合計
//   { game, total: オンラインで遊んだ人の数, users: [{ name, plays, wins, losses, draws }]（上位 limit 人） }
export function rankOnline(totals, { game = null, limit = ONLINE_RANK_LIMIT } = {}) {
    const rows = [];
    for (const user of totals) {
        const sum = { name: user.name, plays: 0, wins: 0, losses: 0, draws: 0 };
        for (const [name, stats] of Object.entries(user.games)) {
            if (game && name !== game) continue;
            for (const field of Object.values(LETTER_FIELD)) sum[field] += stats[field];
        }
        if (sum.plays > 0) rows.push(sum);
    }
    rows.sort((a, b) => b.wins - a.wins || a.losses - b.losses || a.name.localeCompare(b.name, 'ja'));
    return { game, total: rows.length, users: rows.slice(0, Math.max(1, Math.min(ONLINE_RANK_MAX_LIMIT, limit))) };
}

// ===== 名前の変更（POST /rename。1.27.0〜） =====

export const RENAME_HISTORY_BATCH = 25;          // 履歴を付け替える1回の件数（DynamoDB の BatchWrite の上限）
export const RENAME_BUDGET_MS = 6000;            // 1回の呼び出しで履歴を付け替える長さ（Lambda の10秒に収める。超えたら done: false で返す）
export const MOVED_TTL_SECONDS = 30 * 24 * 60 * 60; // 旧名の項目の写し（MOVED#<旧キー>）を残す長さ

// renameUser の返り値（DynamoDB 版・メモリ版で同じ）
//   { status: 'ok', name, done, moved }  name：新しい表示名、done：履歴まで移し終えた、moved：旧名の記録があった（続きの呼び出しも true）
//   { status: 'none', name, done: true, moved: false }  移す記録がなかった（名前だけ変える）
//   { status: 'exists' }  新しい名前にすでに記録がある（初版は断る）　{ status: 'invalid' }  名前が使えない

// 手元で使う保存先（テストと npm run dev:online 用）。DynamoStatsStore と同じ形
export class MemoryStatsStore {
    constructor() {
        this.users = new Map();     // キー → { name, 数… }
        this.recorded = new Set();  // 数えた記録の id（二重に数えない）
        this.histories = new Map(); // キー → 遊んだ履歴の項目の一覧（play-history.js）
        this.rates = new Map();     // 回数の上限の数え（rate-limit.js）
        this.moved = new Map();     // 名前を変えたときの、旧名の項目の写し（キー → 項目。DynamoDB 版は30日で消える）
    }

    // その期間の数を1つ足す。上限なら足さず false
    async claimRate(pk, limit, expiresAt) {
        return claimRateInMemory(this.rates, pk, limit, expiresAt);
    }

    // 名前を変えて、記録（数・お気に入り・履歴）を新しい名前へ移す。返り値は上の「名前の変更」の形
    // 履歴は batch 件ずつ付け替え、budgetMs を超えたら done: false で返す（呼び直すと続きから進む）
    async renameUser(from, to, { budgetMs = RENAME_BUDGET_MS, batch = RENAME_HISTORY_BATCH, now = Date.now } = {}) {
        const fromKey = nameKey(from);
        const toKey = nameKey(to);
        if (!fromKey || !toKey) return { status: 'invalid' };
        const name = normalizeName(to);
        const old = this.users.get(fromKey);
        if (fromKey === toKey) { // 大文字・小文字だけの違い：表示名だけ変える
            if (old) old.name = name;
            return { status: 'ok', name, done: true, moved: Boolean(old) };
        }
        const fresh = this.users.get(toKey);
        if (old) {
            if (fresh) return { status: 'exists' };
            this.moved.set(fromKey, structuredClone(old));
            this.users.set(toKey, { ...old, name, movedFrom: fromKey });
            this.users.delete(fromKey);
        } else if (fresh?.movedFrom !== fromKey) { // 旧名の項目がなく、履歴の続きでもない
            return { status: 'none', name, done: true, moved: false };
        }
        const started = now();
        for (let list = this.histories.get(fromKey) ?? []; list.length > 0; list = this.histories.get(fromKey) ?? []) {
            const target = this.histories.get(toKey) ?? [];
            for (const item of list.splice(0, batch)) if (!target.some((other) => other.sk === item.sk)) target.push(item);
            this.histories.set(toKey, target);
            if (list.length > 0 && now() - started >= budgetMs) return { status: 'ok', name, done: false, moved: true };
        }
        this.histories.delete(fromKey);
        return { status: 'ok', name, done: true, moved: true };
    }

    // 同じ id の記録は2回目から数えない。数えたら true。数えたときだけ、遊んだ履歴にも1件ずつ足す
    async record(record) {
        if (this.recorded.has(record.id)) return false;
        this.recorded.add(record.id);
        for (const { key, item } of historyItemsOf(record)) {
            const list = this.histories.get(key) ?? [];
            if (!list.some((other) => other.sk === item.sk)) list.push(item);
            this.histories.set(key, list);
        }
        for (const { key, name, counters } of groupByUser(record)) {
            const item = this.users.get(key) ?? {};
            for (const [counter, count] of Object.entries(counters)) item[counter] = (item[counter] ?? 0) + count;
            const last = lastPlayedAttribute(record.game);
            if (Number.isFinite(record.at)) item[last] = Math.max(item[last] ?? 0, record.at);
            item.name = name;
            item.updatedAt = record.at;
            this.users.set(key, item);
        }
        return true;
    }

    async get(name) {
        const key = nameKey(name);
        return statsFromItem(key ? this.users.get(key) : null, normalizeName(name));
    }

    // みんなのオンラインの数（GET /stats/online）：{ users: onlineTotalsFromItems の形, partial }
    async onlineTotals() {
        return { users: onlineTotalsFromItems([...this.users.values()]), partial: false };
    }

    // 遊んだ履歴を新しい順に：{ name, items: [...], cursor }（引数は play-history.js の parseHistoryQuery の形）
    async history({ name, from, to, limit, cursor }) {
        const key = nameKey(name);
        return { name: normalizeName(name), ...pageOf(key ? this.histories.get(key) ?? [] : [], { from, to, limit, cursor }) };
    }

    // 遊んだ履歴の、期間ごと・ゲームごとの回数：{ name, by, periods: [...] }
    async historySummary({ name, from, to, by, mode = null }) {
        const key = nameKey(name);
        const { low, high } = sortKeyRange(from, to);
        const items = (key ? this.histories.get(key) ?? [] : []).filter((item) => item.sk >= low && item.sk <= high);
        return { name: normalizeName(name), by, periods: summarize(items, by, mode) };
    }

    // お気に入り：{ name, games: [ゲーム…] }
    async getFavorites(name) {
        const key = nameKey(name);
        return { name: normalizeName(name), games: favoritesFromItem(key ? this.users.get(key) : null) };
    }

    // お気に入りを丸ごと置き換える（games は normalizeFavorites で揃えたもの）
    async setFavorites(name, games) {
        const key = nameKey(name);
        if (!key) return;
        const item = this.users.get(key) ?? { name: normalizeName(name) };
        item.favorites = [...games];
        this.users.set(key, item);
    }
}
