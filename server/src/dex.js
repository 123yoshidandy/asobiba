/**
 * ポケモンいえるかな の共有図鑑（合言葉で開く、みんなの全世代の図鑑。docs/shared-dex.md）の HTTP API
 *   GET  /dex?code=<合言葉>[&since=<ミリ秒>]   図鑑を読む（since があれば、その少し前から後に置かれた答えだけ）
 *   POST /dex                                  新しい図鑑を作る → { code, key }（合言葉は空いている3桁の番号から無作為に。key は旧データの取り込みの鍵）
 *   POST /dex/answer  { code, no, name }       答えを1つ置く。先着勝ち（すでに答えがあれば { ok: false, entry }）
 *   POST /dex/import  { code, key, names, items }  旧データの塊を置く。鍵が合い、ふつうの答えがまだ1つもない図鑑だけ
 * 1つの図鑑は1つの項目（DEX#<合言葉>）。答えは map の e に「番号 → [回答者名, 時刻, 置いた時刻?]」で持つ
 * 書き込み（作る・答える・取り込む）は、IP ごとに数えて上限を超えたら 429。答え・取り込みは合言葉ごとにも数える
 * 図鑑は、作った時点では7日で消える（答えが1つもない図鑑に合言葉を長く押さえさせない）。最初の答えか取り込みで、最後の書き込みから1年に延びる（expiresAt）
 * 保存先（store）は { get, create, putAnswer, putImported, claimRate } を持つ（dex-store.js の DynamoDexStore・下の MemoryDexStore）
 */

import { createHash, randomBytes, randomInt } from 'node:crypto';
import {
    cleanName, codeFromNumber, isDexNo, normalizeCode, CODE_MAX, CODE_MIN, IMPORT_FALLBACK_NAME, MAX_NO, NAME_MAX
} from '../../games/pokemon-ierukana/public/js/shared-dex.js';
import { IMPORT_MAX_ITEMS, IMPORT_MAX_NAMES } from '../../games/pokemon-ierukana/public/js/old-data.js';

export const DEX_TTL_SECONDS = 365 * 24 * 60 * 60;        // 最後の書き込みから1年
export const DEX_EMPTY_TTL_SECONDS = 7 * 24 * 60 * 60;    // 答えが1つもない図鑑は、作ってから7日
export const LIMITS = {
    createsPerIpPerDay: 10,     // 1つの IP が1日に作れる図鑑
    createAttempts: 30,         // 空きの合言葉を探す試行の上限（空きが少なくても書き込みを数十回で打ち切り、409 を返す）
    createsPerDay: 500,         // 全体で1日に作れる図鑑（荒らされてもテーブルが膨らまない）
    writesPerIpPerHour: 1200,   // 1つの IP の1時間の答え・取り込みの塊（速く答えても1分に20匹ほど）
    writesPerCodePerHour: 100,  // 1つの合言葉の1時間の答え・取り込みの塊（IP を替えても、1つの図鑑を一度に埋められない）
    requestChars: 16_000,       // 本文の上限
    sinceOverlapMs: 15_000      // since の少し前から返す（同じ時刻に置かれた答えを取りこぼさない。画面は重ねて足しても同じ）
};
const IMPORT_LATEST_TS = Date.UTC(2100, 0, 1);
const IMPORT_RETRIES = 3;
const DAY_SECONDS = 24 * 60 * 60;
const HEADERS = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
};

const reply = (statusCode, body) => ({ statusCode, headers: HEADERS, body: body === undefined ? '' : JSON.stringify(body) });
const sha256 = text => createHash('sha256').update(text).digest('hex');
export const hashKey = key => sha256(`dex-import:${key}`);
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
        code: item.code,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        count: Object.keys(item.e ?? {}).length,
        importOpen: Boolean(item.importKey) && !(item.plays > 0),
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
function readBody(event) {
    let text = event.body ?? '';
    if (event.isBase64Encoded) text = Buffer.from(text, 'base64').toString('utf8');
    if (text.length > LIMITS.requestChars) return null;
    try {
        const body = JSON.parse(text || 'null');
        return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
    } catch {
        return null;
    }
}

// 旧データの塊を確かめ、置く答えの候補 [番号, [回答者名, 時刻, 置いた時刻]] にする。形が違えば理由の文字
// 1件ずつの不正（番号・名前の位置・時刻）は invalid に数え、塊の中の同じ番号は先のものを残して already に数える
export function parseImportChunk({ names, items }, at) {
    if (!Array.isArray(names) || names.length < 1 || names.length > IMPORT_MAX_NAMES || !names.every(name => typeof name === 'string')) {
        return '回答者名の一覧の形が違います';
    }
    if (!Array.isArray(items) || items.length < 1 || items.length > IMPORT_MAX_ITEMS) return `回答は1〜${IMPORT_MAX_ITEMS}件ずつ送ってください`;
    const players = names.map(name => cleanName(name) || IMPORT_FALLBACK_NAME);
    const seen = new Set();
    const candidates = [];
    let invalid = 0;
    let already = 0;
    for (const item of items) {
        const [no, index, when] = Array.isArray(item) ? item : [];
        if (!isDexNo(no) || !Number.isInteger(index) || index < 0 || index >= players.length
            || !Number.isFinite(when) || when <= 0 || when > IMPORT_LATEST_TS) {
            invalid += 1;
            continue;
        }
        if (seen.has(no)) {
            already += 1;
            continue;
        }
        seen.add(no);
        candidates.push([no, [players[index], Math.floor(when), at]]);
    }
    return { candidates, invalid, already };
}

export function createDexHandler({
    store, now = () => Date.now(), randomBytes: random = size => randomBytes(size), randomInt: pick = n => randomInt(n),
    log = entry => console.log(JSON.stringify(entry))
}) {
    // IP はそのまま置かず、期間ごとに変わる印にする（上限を数えるためだけ）
    const ipKeyOf = (event, period) => {
        const ip = event.requestContext?.http?.sourceIp ?? event.requestContext?.identity?.sourceIp ?? 'unknown';
        return sha256(`${period}:${ip}`).slice(0, 24);
    };
    const claimWrite = async (event, at) => {
        const hour = new Date(at).toISOString().slice(0, 13);
        return store.claimRate(`DEXRATE#w#${hour}#${ipKeyOf(event, hour)}`, LIMITS.writesPerIpPerHour, Math.floor(at / 1000) + 2 * 3600);
    };
    // IP ごとの上限に加えて、合言葉ごとの上限も数える（図鑑がない・形が違う合言葉は、呼ぶ前に弾いてある）
    const claimWriteFor = async (event, at, code) => {
        if (!(await claimWrite(event, at))) return false;
        const hour = new Date(at).toISOString().slice(0, 13);
        return store.claimRate(`DEXRATE#wc#${hour}#${code}`, LIMITS.writesPerCodePerHour, Math.floor(at / 1000) + 2 * 3600);
    };
    const tooMany = () => reply(429, { error: '書き込みが多すぎます。しばらくしてからお試しください' });
    const expiresOf = at => Math.floor(at / 1000) + DEX_TTL_SECONDS;
    const emptyExpiresOf = at => Math.floor(at / 1000) + DEX_EMPTY_TTL_SECONDS;

    async function getDex(event) {
        const query = event.queryStringParameters ?? {};
        const code = normalizeCode(query.code);
        if (!code) return reply(400, { error: '合言葉の形が違います' });
        const since = Number(query.since);
        const item = await store.get(code);
        // 期限を過ぎた図鑑は、TTL で消えるまでの間も見つからないことにする（その番号は新しい図鑑に使い回す）
        if (!item || item.expiresAt < Math.floor(now() / 1000)) return reply(404, { error: 'その合言葉の図鑑は見つかりません' });
        return reply(200, dexView(item, Number.isFinite(since) && since > 0 ? since : 0));
    }

    async function createDex(event) {
        if (readBody(event) === null && (event.body ?? '') !== '') return reply(400, { error: '本文が読めません' });
        const at = now();
        const day = new Date(at).toISOString().slice(0, 10);
        const dayEnd = Math.floor(at / 1000) + 2 * DAY_SECONDS;
        if (!(await store.claimRate(`DEXRATE#c#${day}#${ipKeyOf(event, day)}`, LIMITS.createsPerIpPerDay, dayEnd))
            || !(await store.claimRate(`DEXRATE#c#${day}#all`, LIMITS.createsPerDay, dayEnd))) {
            return reply(429, { error: '今日はこれ以上図鑑を作れません。あしたまたお試しください' });
        }
        const key = Buffer.from(random(16)).toString('hex');
        // 001〜999 から無作為に選び（重ならないよう、並べ替えの先頭から取る）、使われていない番号（期限を過ぎてまだ消えていないものも空きとみなす）に、条件付きで置く
        // 空きが多いうちは1回で決まる。試行は createAttempts 回で打ち切り、見つからなければ 409（埋まりかけでも書き込みを使い切らない）
        const order = Array.from({ length: CODE_MAX - CODE_MIN + 1 }, (_, i) => CODE_MIN + i);
        const tries = Math.min(LIMITS.createAttempts, order.length);
        for (let i = 0; i < tries; i += 1) {
            const j = i + pick(order.length - i);
            [order[i], order[j]] = [order[j], order[i]];
            const n = order[i];
            const code = codeFromNumber(n);
            const item = {
                pk: dexPk(code), code, createdAt: at, updatedAt: at, expiresAt: emptyExpiresOf(at),
                rev: 0, plays: 0, importKey: hashKey(key), e: {}
            };
            if (await store.create(item, { nowSeconds: Math.floor(at / 1000) })) {
                log({ event: 'dex_created', code });
                return reply(200, { code, key, createdAt: at });
            }
        }
        log({ event: 'dex_full' });
        return reply(409, { error: '共有図鑑の番号（001〜999）がすべて使われています。しばらくしてから（使われなくなった図鑑が消えてから）お試しください' });
    }

    async function answerDex(event) {
        const body = readBody(event);
        if (!body) return reply(400, { error: '本文が読めません' });
        const code = normalizeCode(body.code);
        if (!code) return reply(400, { error: '合言葉の形が違います' });
        if (!isDexNo(body.no)) return reply(400, { error: `図鑑番号は1〜${MAX_NO}です` });
        const name = cleanName(body.name);
        if (!name) return reply(400, { error: `名前を1〜${NAME_MAX}文字で入れてください` });
        const at = now();
        if (!(await claimWriteFor(event, at, code))) return tooMany();
        const value = [name, at];
        const result = await store.putAnswer(code, body.no, value, { at, expiresAt: expiresOf(at) });
        if (result === 'ok') return reply(200, { ok: true, entry: toEntry(body.no, value) });
        // 置けなかった：図鑑がないか、先に答えた人がいる
        const item = await store.get(code, { consistent: true });
        if (!item) return reply(404, { error: 'その合言葉の図鑑は見つかりません' });
        const existing = item.e?.[String(body.no)];
        if (!existing) throw new Error('答えを置けませんでした');
        return reply(200, { ok: false, entry: toEntry(body.no, existing) });
    }

    async function importDex(event) {
        const body = readBody(event);
        if (!body) return reply(400, { error: '本文が読めません' });
        const code = normalizeCode(body.code);
        if (!code) return reply(400, { error: '合言葉の形が違います' });
        if (typeof body.key !== 'string' || !/^[0-9a-f]{32}$/.test(body.key)) return reply(403, { error: '取り込みの鍵が違います' });
        const at = now();
        const parsed = parseImportChunk(body, at);
        if (typeof parsed === 'string') return reply(400, { error: parsed });
        if (!(await claimWriteFor(event, at, code))) return tooMany();
        const keyHash = hashKey(body.key);
        // 読んでから、読んだ版（rev）のままなら置く。ほかの書き込みと重なったら、読み直してやり直す
        for (let attempt = 0; attempt < IMPORT_RETRIES; attempt += 1) {
            const item = await store.get(code, { consistent: true });
            if (!item) return reply(404, { error: 'その合言葉の図鑑は見つかりません' });
            if (item.importKey !== keyHash) return reply(403, { error: '取り込みの鍵が違います（取り込めるのは、図鑑を作った端末だけです）' });
            if (item.plays > 0) return reply(409, { error: 'この図鑑はもう答えが入っているので、取り込めません（新しい図鑑を作って取り込んでください）' });
            const fresh = parsed.candidates.filter(([no]) => !item.e?.[String(no)]);
            const counts = { added: fresh.length, already: parsed.already + parsed.candidates.length - fresh.length, invalid: parsed.invalid };
            if (fresh.length === 0) return reply(200, { ok: true, ...counts });
            if (await store.putImported(code, fresh, { rev: item.rev ?? 0, keyHash, at, expiresAt: expiresOf(at) })) {
                return reply(200, { ok: true, ...counts });
            }
        }
        return reply(409, { error: 'ほかの書き込みと重なりました。もう一度お試しください' });
    }

    return async event => {
        const method = event.requestContext?.http?.method ?? event.httpMethod ?? 'GET';
        const path = (event.rawPath ?? event.path ?? '/').replace(/\/+$/, '') || '/';
        try {
            if (method === 'OPTIONS') return reply(204);
            if (method === 'GET' && path.endsWith('/dex')) return await getDex(event);
            if (method === 'POST' && path.endsWith('/dex')) return await createDex(event);
            if (method === 'POST' && path.endsWith('/dex/answer')) return await answerDex(event);
            if (method === 'POST' && path.endsWith('/dex/import')) return await importDex(event);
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

    // 読んだ版（rev）のままで、鍵が合い、ふつうの答えがなければ置く。置いたら true
    async putImported(code, entries, { rev, keyHash, at, expiresAt }) {
        const item = this.items.get(dexPk(code));
        if (!item || item.rev !== rev || item.importKey !== keyHash || item.plays !== 0) return false;
        for (const [no, value] of entries) item.e[String(no)] = structuredClone(value);
        Object.assign(item, { updatedAt: at, expiresAt, rev: item.rev + 1 });
        return true;
    }

    async claimRate(pk, limit, expiresAt) {
        const item = this.items.get(pk) ?? { pk, count: 0, expiresAt };
        if (item.count >= limit) return false;
        this.items.set(pk, { ...item, count: item.count + 1 });
        return true;
    }
}
