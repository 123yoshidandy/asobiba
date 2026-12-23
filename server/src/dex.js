/**
 * ポケモンいえるかな の共有図鑑（みんなで埋める、1つだけの全世代の図鑑。docs/shared-dex.md）の HTTP API
 *   GET  /dex[?since=<ミリ秒>]     図鑑を読む（since があれば、その少し前から後に置かれた答えだけ）。まだ答えがなければ空の図鑑を返す
 *   POST /dex/answer  { no, name }  答えを1つ置く。先着勝ち（すでに答えがあれば { ok: false, entry }）。図鑑がなければ（期限切れ・初回）ここで作る
 *   POST /dex                       前の版の画面（キャッシュされた PWA）のための互換。図鑑がなければ作り、LEGACY_CODE を返すだけ
 * 図鑑は1つだけで、保存先の項目は固定（DEX#<SHARED_CODE>）。以前の合言葉ごとの図鑑（DEX#001〜DEX#999）は、読みも書きも消しもせず、TTL で消えるまで放っておく
 * 前の版の画面が送る code は無視する（どの合言葉を開いても、この1つの図鑑が返る）。取り込み（POST /dex/import）はなくした（404）
 * 項目は map の e に「番号 → [回答者名, 時刻, 置いた時刻?]」で持つ。置いた時刻は前の版の取り込みの答えにだけある
 * 書き込み（答える・互換の作成）は、IP ごとに数えて上限を超えたら 429。答えは図鑑全体でも数える
 * 図鑑は、作った時点では7日で消える。最初の答えで、最後の書き込みから1年に延びる（expiresAt）
 * 保存先（store）は { get, create, putAnswer, claimRate } を持つ（dex-store.js の DynamoDexStore・下の MemoryDexStore）
 */

import { corsHeaders, makeReply, readBody as readJsonBody, ipKeyOf } from 'netplay-kit/server/http-utils.js';
import { claimRateInMemory } from 'netplay-kit/server/rate-limit.js';
import { cleanName, isDexNo, MAX_NO, NAME_MAX } from '../../games/pokemon-ierukana/public/js/shared-dex.js';

export const DEX_TTL_SECONDS = 365 * 24 * 60 * 60;        // 最後の書き込みから1年
export const DEX_EMPTY_TTL_SECONDS = 7 * 24 * 60 * 60;    // 答えが1つもない図鑑は、作ってから7日
export const LIMITS = {
    writesPerIpPerHour: 1200,   // 1つの IP の1時間の答えの数（速く答えても1分に20匹ほど）
    writesPerDexPerHour: 600,   // 図鑑全体の1時間の「新しく置けた」答え（先着負けは数えない。IP を替えても、一度に埋め尽くせない）
    requestChars: 16_000,       // 本文の上限
    sinceOverlapMs: 15_000      // since の少し前から返す（同じ時刻に置かれた答えを取りこぼさない。画面は重ねて足しても同じ）
};
// 保存先の項目の名前（DEX#shared）。数字3桁の合言葉（前の版の DEX#001〜DEX#999）とは重ならない。手元で別の図鑑を使うときだけ createDexHandler の code で替える
export const SHARED_CODE = 'shared';
// 前の版の画面が、合言葉（3桁の数字）として受け取れる値。前の画面は、どの合言葉で読んでも同じ図鑑を返される
export const LEGACY_CODE = '001';
const reply = makeReply(corsHeaders('GET, POST, OPTIONS'));
export const dexPk = code => `DEX#${code}`;

// 項目の答え（[回答者名, 時刻, 置いた時刻?]）を、返す形 [番号, 回答者名, 時刻] にする
const toEntry = (no, value) => [Number(no), value[0], value[1]];
const placedAt = value => value[2] ?? value[1];

// 図鑑の項目を、画面に返す形にする（鍵は返さない）。since があれば、その少し前より後に置かれた答えだけ
export function dexView(item, since = 0) {
    const from = since > 0 ? since - LIMITS.sinceOverlapMs : -Infinity;
    const entries = Object.entries(item.e ?? {})
        .filter(([, value]) => placedAt(value) >= from)
        .map(([no, value]) => toEntry(no, value))
        .sort((a, b) => a[0] - b[0]);
    return {
        code: LEGACY_CODE,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        count: Object.keys(item.e ?? {}).length,
        importOpen: false, // 前の版の画面のための値（取り込みはなくなった）
        full: !(since > 0),
        entries
    };
}

// DynamoDB の項目の大きさ（バイト）の見積もり。文字列は UTF-8、数は桁の半分＋1、map・list は3バイト＋要素ごとに1バイト
export function itemSize(value) {
    if (typeof value === 'string') return Buffer.byteLength(value, 'utf8');
    if (typeof value === 'number') return Math.ceil(String(Math.abs(value)).replace(/[.-]/g, '').length / 2) + 1;
    if (typeof value === 'boolean' || value === null) return 1;
    if (Array.isArray(value)) return 3 + value.reduce((sum, item) => sum + 1 + itemSize(item), 0);
    return 3 + Object.entries(value).reduce((sum, [key, item]) => sum + 1 + Buffer.byteLength(key, 'utf8') + itemSize(item), 0);
}
// 項目の最上位は map と違い、属性の名前と値の合計
export const topItemSize = item => Object.entries(item).reduce((sum, [key, value]) => sum + Buffer.byteLength(key, 'utf8') + itemSize(value), 0);

// 本文を読む（API Gateway は base64 で渡すことがある）。読めなければ null
const readBody = (event) => readJsonBody(event, LIMITS.requestChars);

export function createDexHandler({ store, code = SHARED_CODE, now = () => Date.now(), log = entry => console.log(JSON.stringify(entry)) }) {
    const claimWrite = async (event, at) => {
        const hour = new Date(at).toISOString().slice(0, 13);
        return store.claimRate(`DEXRATE#w#${hour}#${ipKeyOf(event, hour)}`, LIMITS.writesPerIpPerHour, Math.floor(at / 1000) + 2 * 3600);
    };
    // 図鑑全体の上限は、「新しく置ける」書き込みだけを数える（答え済みの番号を送り続けても、持ち主の答えを止められない）。
    // 先着負けなど置けない要求は、IP ごとの上限（claimWrite）だけが数える
    const claimNewWrite = at => {
        const hour = new Date(at).toISOString().slice(0, 13);
        return store.claimRate(`DEXRATE#wc#${hour}#${code}`, LIMITS.writesPerDexPerHour, Math.floor(at / 1000) + 2 * 3600);
    };
    // 次の正時までの分数（上限が戻るまで）
    const minutesToNextHour = at => Math.max(1, Math.ceil((3600_000 - (at % 3600_000)) / 60_000));
    const tooMany = () => reply(429, { error: '書き込みが多すぎます。しばらくしてからお試しください' });
    const tooManyForDex = at => reply(429, { error: `この図鑑は、いま書き込みが多すぎます。あと${minutesToNextHour(at)}分ほどしてからお試しください` });
    const expiresOf = at => Math.floor(at / 1000) + DEX_TTL_SECONDS;
    const emptyExpiresOf = at => Math.floor(at / 1000) + DEX_EMPTY_TTL_SECONDS;
    const isLive = (item, at) => Boolean(item) && item.expiresAt >= Math.floor(at / 1000);
    const emptyItem = at => ({ pk: dexPk(code), code, createdAt: at, updatedAt: at, expiresAt: emptyExpiresOf(at), rev: 0, plays: 0, e: {} });
    // 図鑑がなければ（初回・期限切れ）空の図鑑を置く。同時に作られても、先に置かれたほうが残る
    const ensureDex = async (item, at) => {
        if (isLive(item, at)) return;
        if (await store.create(emptyItem(at), { nowSeconds: Math.floor(at / 1000) })) log({ event: 'dex_created' });
    };

    async function getDex(event) {
        const query = event.queryStringParameters ?? {};
        const since = Number(query.since);
        const at = now();
        const item = await store.get(code);
        // 期限を過ぎた図鑑は、TTL で消えるまでの間も、ないことにする。まだ答えがないだけなので、404 にせず空の図鑑を返す
        const live = isLive(item, at) ? item : { createdAt: at, updatedAt: at, e: {} };
        return reply(200, dexView(live, Number.isFinite(since) && since > 0 ? since : 0));
    }

    // 前の版の画面のための互換：図鑑を用意して、前の画面が開ける合言葉を返す（鍵は取り込みがなくなったので、形だけ）
    async function createDex(event) {
        if (readBody(event) === null && (event.body ?? '') !== '') return reply(400, { error: '本文が読めません' });
        const at = now();
        if (!(await claimWrite(event, at))) return tooMany();
        const item = await store.get(code);
        await ensureDex(item, at);
        return reply(200, { code: LEGACY_CODE, key: '0'.repeat(32), createdAt: isLive(item, at) ? item.createdAt : at });
    }

    async function answerDex(event) {
        const body = readBody(event);
        if (!body) return reply(400, { error: '本文が読めません' });
        if (!isDexNo(body.no)) return reply(400, { error: `図鑑番号は1〜${MAX_NO}です` });
        const name = cleanName(body.name);
        if (!name) return reply(400, { error: `名前を1〜${NAME_MAX}文字で入れてください` });
        const at = now();
        if (!(await claimWrite(event, at))) return tooMany();
        // 答え済みの番号は、置けないので、図鑑全体の上限を数えずに答える
        const current = await store.get(code);
        const taken = isLive(current, at) ? current.e?.[String(body.no)] : null;
        if (taken) return reply(200, { ok: false, entry: toEntry(body.no, taken) });
        if (!(await claimNewWrite(at))) return tooManyForDex(at);
        await ensureDex(current, at);
        const value = [name, at];
        const result = await store.putAnswer(code, body.no, value, { at, expiresAt: expiresOf(at) });
        if (result === 'ok') return reply(200, { ok: true, entry: toEntry(body.no, value) });
        // 置けなかった：先に答えた人がいる
        const item = await store.get(code, { consistent: true });
        const existing = item?.e?.[String(body.no)];
        if (!existing) throw new Error('答えを置けませんでした');
        return reply(200, { ok: false, entry: toEntry(body.no, existing) });
    }

    return async event => {
        const method = event.requestContext?.http?.method ?? event.httpMethod ?? 'GET';
        const path = (event.rawPath ?? event.path ?? '/').replace(/\/+$/, '') || '/';
        try {
            if (method === 'OPTIONS') return reply(204);
            if (method === 'GET' && path.endsWith('/dex')) return await getDex(event);
            if (method === 'POST' && path.endsWith('/dex')) return await createDex(event);
            if (method === 'POST' && path.endsWith('/dex/answer')) return await answerDex(event);
            return reply(404, { error: 'ありません' });
        } catch (error) {
            log({ event: 'dex_api_failed', method, path, error: error.name, message: error.message });
            return reply(500, { error: 'うまくいきませんでした。あとでお試しください' });
        }
    };
}

// 手元のテスト用の保存先（DynamoDexStore と同じ形）。項目は構造を複製して持つ
export class MemoryDexStore {
    constructor() { this.items = new Map(); }

    async get(code) {
        const item = this.items.get(dexPk(code));
        return item ? structuredClone(item) : null;
    }

    // 同じ番号がないか、あっても期限を過ぎていれば置く
    async create(item, { nowSeconds = 0 } = {}) {
        const existing = this.items.get(item.pk);
        if (existing && !(existing.expiresAt < nowSeconds)) return false;
        this.items.set(item.pk, structuredClone(item));
        return true;
    }

    // 'ok'（置いた）か 'conflict'（図鑑がない・答えがある）
    async putAnswer(code, no, value, { at, expiresAt }) {
        const item = this.items.get(dexPk(code));
        if (!item || item.e[String(no)]) return 'conflict';
        item.e[String(no)] = structuredClone(value);
        Object.assign(item, { updatedAt: at, expiresAt, rev: item.rev + 1, plays: item.plays + 1 });
        return 'ok';
    }

    async claimRate(pk, limit, expiresAt) {
        return claimRateInMemory(this.items, pk, limit, expiresAt);
    }
}
