/**
 * 共有図鑑（みんなで埋める、1つだけの全世代の図鑑）の、画面とサーバーが共有する決まり。DOM に触れない純粋な関数
 * サーバーは server/src/dex.js（web-games-online の HTTP API。GET /dex・POST /dex/answer）。図鑑は1つだけで、合言葉はない
 * - 答えは [図鑑番号, 回答者名, 時刻（ミリ秒）, 置いた時刻（ミリ秒。前の版の取り込みの答えだけ）]
 */

import { POKEDEX } from './pokedex.js';

export const NAME_MAX = 20;
export const MAX_NO = POKEDEX.length;
export const FALLBACK_NAME = '名無し';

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
        .map(([no, player, ts]) => ({ no, ts, player: player || FALLBACK_NAME }))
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

// ---- HTTP API ----

export class DexApiError extends Error {
    constructor(message, status, body) {
        super(message);
        this.status = status;
        this.body = body;
    }
}

// baseUrl は記録の API と同じ場所（user-stats.js の resolveStatsUrl）。fetch はテストで差し替える
export function createDexApi({ baseUrl, fetch: doFetch = globalThis.fetch?.bind(globalThis), timeoutMs = 15000 }) {
    const request = async (signal, method, path, { query, body } = {}) => {
        const url = new URL(`${baseUrl.replace(/\/+$/, '')}${path}`);
        Object.entries(query ?? {}).forEach(([key, value]) => url.searchParams.set(key, String(value)));
        const response = await doFetch(url.toString(), {
            method,
            headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
            cache: 'no-store',
            signal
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
    // 返事が来ないままだと、次の回答を受け付けられないので打ち切る
    const call = async (...args) => {
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), timeoutMs);
        try {
            return await request(abort.signal, ...args);
        } catch (error) {
            if (abort.signal.aborted) throw new Error('時間内に返事がありません');
            throw error;
        } finally {
            clearTimeout(timer);
        }
    };
    return {
        get: (since = 0) => call('GET', '/dex', { query: since ? { since } : {} }),
        answer: (no, name) => call('POST', '/dex/answer', { body: { no, name } })
    };
}
