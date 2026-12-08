/**
 * 共有図鑑（合言葉で開く、みんなの全世代の図鑑）の、画面とサーバーが共有する決まり。DOM に触れない純粋な関数
 * サーバーは server/src/dex.js（web-games-online の HTTP API。GET /dex・POST /dex・POST /dex/answer・POST /dex/import）
 *
 * - 合言葉：3桁の数字（001〜999）。サーバーが空いている番号から無作為に選ぶ。000 は使わない（空や既定の値に見えるため）
 *   入力は全角数字・前後の空白を許し、1〜2桁なら前を0で埋める。見せるときは常に3桁
 *   番号は少ないので、誰でも試せば開ける（できるのは正しい答えを足すことだけ。旧データの取り込みは作った端末の鍵が要る）
 * - 答えは [図鑑番号, 回答者名, 時刻（ミリ秒）, 置いた時刻（ミリ秒。取り込んだ答えだけ）]
 */

import { POKEDEX } from './pokedex.js';
import { importChunks, IMPORT_CHUNK_SIZE } from './old-data.js';

export const CODE_MIN = 1;
export const CODE_MAX = 999;
export const NAME_MAX = 20;
export const MAX_NO = POKEDEX.length;
export const IMPORT_FALLBACK_NAME = '旧データ';
export const RECENT_MAX = 8;

// 番号（1〜999）を合言葉（3桁）にする
export const codeFromNumber = n => String(n).padStart(3, '0');

// 入力された合言葉を、比べられる形（3桁の数字）にする。形が違えば・範囲の外なら null
export function normalizeCode(raw) {
    const text = String(raw ?? '').normalize('NFKC').trim();
    if (!/^\d{1,3}$/.test(text)) return null;
    const n = Number(text);
    return n >= CODE_MIN && n <= CODE_MAX ? codeFromNumber(n) : null;
}

export const isCode = code => typeof code === 'string' && /^\d{3}$/.test(code) && Number(code) >= CODE_MIN && Number(code) <= CODE_MAX;
export const formatCode = code => String(code ?? '');

// 制御文字・向きを変える文字・ゼロ幅の文字を除き、空白を1つにまとめ、20文字まで
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001F\u007F-\u009F​-‏‪-‮⁠-⁩﻿]/g;
export function cleanName(raw) {
    if (typeof raw !== 'string') return '';
    const text = raw.normalize('NFC').replace(CONTROL, '').replace(/\s+/g, ' ').trim();
    return [...text].slice(0, NAME_MAX).join('').trim();
}

export const isDexNo = no => Number.isInteger(no) && no >= 1 && no <= MAX_NO;

// ---- 図鑑の状態（logic.js と同じ形。全世代） ----

// サーバーの答えの一覧から、logic.js の状態を作る（答えた順＝時刻の順。同じ時刻は番号の順）
export function stateFromEntries(entries, startedAt = 0) {
    const answers = entries
        .filter(entry => Array.isArray(entry) && isDexNo(entry[0]))
        .map(([no, player, ts]) => ({ no, ts, player: player || IMPORT_FALLBACK_NAME }))
        .sort((a, b) => a.ts - b.ts || a.no - b.no);
    const seen = new Set();
    return { mode: 'all', gen: 0, startedAt, answers: answers.filter(answer => (seen.has(answer.no) ? false : seen.add(answer.no))) };
}

// 届いた答え（差分）を、手元の答えの表（番号 → 答え）に足す。先にあるものは変えない（先着勝ちで、答えは書き換わらない）
// 足した答えの配列を返す
export function mergeEntries(table, entries) {
    const added = [];
    for (const entry of entries ?? []) {
        if (!Array.isArray(entry) || !isDexNo(entry[0]) || table.has(entry[0])) continue;
        table.set(entry[0], entry);
        added.push(entry);
    }
    return added;
}

// ---- 読みに行く間隔 ----
// 開いている間は5秒ごと。2分変わらなければ10秒ごと。隠れている間は読まない（null）。失敗が続いたら伸ばす（最大60秒）
export const POLL_FAST_MS = 5000;
export const POLL_SLOW_MS = 10000;
export const POLL_IDLE_AFTER_MS = 120000;
export const POLL_MAX_MS = 60000;

export function pollDelay({ hidden = false, idleMs = 0, errors = 0 } = {}) {
    if (hidden) return null;
    if (errors > 0) return Math.min(POLL_MAX_MS, POLL_FAST_MS * 2 ** errors);
    return idleMs >= POLL_IDLE_AFTER_MS ? POLL_SLOW_MS : POLL_FAST_MS;
}

// ---- 最近開いた図鑑（端末に覚える） ----

// 一覧の先頭に入れる（同じ合言葉は前のものを消す）。RECENT_MAX 件まで
export function rememberCode(list, code, info = {}) {
    if (!isCode(code)) return Array.isArray(list) ? list : [];
    const rest = (Array.isArray(list) ? list : []).filter(item => item?.code !== code && isCode(item?.code));
    return [{ code, ...info }, ...rest].slice(0, RECENT_MAX);
}

export const forgetCode = (list, code) => (Array.isArray(list) ? list : []).filter(item => item?.code !== code);

// ---- HTTP API ----

export class DexApiError extends Error {
    constructor(message, status, body) {
        super(message);
        this.status = status;
        this.body = body;
    }
}

// baseUrl は記録の API と同じ場所（user-stats.js の resolveStatsUrl）。fetch はテストで差し替える
export function createDexApi({ baseUrl, fetch: doFetch = globalThis.fetch?.bind(globalThis) }) {
    const call = async (method, path, { query, body } = {}) => {
        const url = new URL(`${baseUrl.replace(/\/+$/, '')}${path}`);
        Object.entries(query ?? {}).forEach(([key, value]) => url.searchParams.set(key, String(value)));
        const response = await doFetch(url.toString(), {
            method,
            headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
            cache: 'no-store'
        });
        let data = null;
        try {
            data = await response.json();
        } catch {
            data = null;
        }
        if (!response.ok) throw new DexApiError(data?.error ?? `通信に失敗しました（${response.status}）`, response.status, data);
        return data;
    };
    return {
        get: (code, since = 0) => call('GET', '/dex', { query: since ? { code, since } : { code } }),
        create: () => call('POST', '/dex', { body: {} }),
        answer: (code, no, name) => call('POST', '/dex/answer', { body: { code, no, name } }),
        importChunk: (code, key, chunk) => call('POST', '/dex/import', { body: { code, key, names: chunk.names, items: chunk.items } })
    };
}

// 旧データ（old-data.js の parseOldData の answers）を、塊に分けて1つずつ送る。onProgress({ sent, total, counts })
// サーバーは先着勝ちで重複を数えるだけなので、途中で止まっても、同じデータをもう一度送れば残りが入る
export async function importToDex(api, code, key, answers, { onProgress = () => {}, size = IMPORT_CHUNK_SIZE } = {}) {
    const chunks = importChunks(answers, { size });
    const counts = { added: 0, already: 0, invalid: 0 };
    let sent = 0;
    onProgress({ sent, total: answers.length, counts });
    for (const chunk of chunks) {
        const result = await api.importChunk(code, key, chunk);
        for (const name of Object.keys(counts)) counts[name] += Number(result?.[name]) || 0;
        sent += chunk.items.length;
        onProgress({ sent, total: answers.length, counts });
    }
    return counts;
}
