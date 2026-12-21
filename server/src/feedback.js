/**
 * GitHub のアカウントがなくても要望・不具合を送れる入口（docs/feedback.md）
 *   POST /feedback  本文 { title, body?, game?, kind?, contact?, name?, website? }
 * 受け取った内容は DynamoDB に置くだけで、Issue にするのは、あとで動く GitHub Actions（scripts/feedback-to-issues.mjs）
 * 本文が読めない・形が違うものは 400、1日の上限を超えたら 429。同じ内容の送り直し（二度押し）は、受け付けたことにして何もしない
 * website は人に見せない欄（ハニーポット）。入っていたらボットとみなし、受け付けたふりをして捨てる
 * 保存先（store）は { claimRate, putAllUnique } を持つ（DynamoFeedbackStore・MemoryFeedbackStore）
 */

import { randomBytes } from 'node:crypto';
import { isGameName } from 'netplay-kit/server/game-name.js';
import { corsHeaders, makeReply, readBody as readJsonBody, ipKeyOf, sha256 } from 'netplay-kit/server/http-utils.js';
import { claimRateInMemory } from 'netplay-kit/server/rate-limit.js';

export const LIMITS = { title: 100, body: 4000, contact: 100, name: 12 };
export const KINDS = ['bug', 'request', 'other'];
const MAX_REQUEST_LENGTH = 12_000; // 本文の上限（JSON の飾りと、\u の書き方の分を見込む）
export const PER_IP_PER_DAY = 100;
export const ALL_PER_DAY = 1000; // 全体の上限。荒らされても Issue を埋め尽くされない
const PENDING_TTL_SECONDS = 30 * 24 * 60 * 60; // Issue にならなかった受け付けを残す長さ
const DAY_SECONDS = 24 * 60 * 60;
const reply = makeReply(corsHeaders('POST, OPTIONS'));

// 制御文字（改行・タブは oneLine でないときだけ残す）と、向きを変える文字・ゼロ幅の文字を取り除く
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F​-‏‪-‮⁦-⁩﻿]/g;

export function cleanText(value, maxLength, { oneLine = false } = {}) {
    if (typeof value !== 'string') return '';
    let text = value.normalize('NFC').replace(/\r\n?/g, '\n').replace(CONTROL, '');
    text = oneLine ? text.replace(/\s+/g, ' ') : text.replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n');
    return [...text.trim()].slice(0, maxLength).join('');
}

// 受け取った本文を、保存する形にする。形が違えば理由の文字
export function normalizeFeedback(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return '本文が読めません';
    const title = cleanText(body.title, LIMITS.title, { oneLine: true });
    if (!title) return 'タイトルがありません';
    const game = body.game === undefined || body.game === null || body.game === '' ? '' : body.game;
    if (game && !isGameName(game)) return 'ゲームの名前が違います';
    const kind = body.kind === undefined || body.kind === '' ? 'other' : body.kind;
    if (!KINDS.includes(kind)) return '種別の形が違います';
    return {
        title,
        body: cleanText(body.body, LIMITS.body),
        game,
        kind,
        contact: cleanText(body.contact, LIMITS.contact, { oneLine: true }),
        name: cleanText(body.name, LIMITS.name, { oneLine: true }) // 利用者が自分で付けた表示名（ログイン・ロビーの名前）。Issue の振り分けに使う（#176）
    };
}

// 本文を読む（API Gateway は base64 で渡すことがある）。読めなければ null
const readBody = (event) => readJsonBody(event, MAX_REQUEST_LENGTH, { objectOnly: false });

export function createFeedbackHandler({
    store, now = () => Date.now(), randomId = () => randomBytes(4).toString('hex'),
    log = (entry) => console.log(JSON.stringify(entry))
}) {
    return async (event) => {
        const method = event.requestContext?.http?.method ?? event.httpMethod ?? 'POST';
        const path = (event.rawPath ?? event.path ?? '/').replace(/\/+$/, '') || '/';
        try {
            if (method === 'OPTIONS') return reply(204);
            if (method !== 'POST' || !path.endsWith('/feedback')) return reply(404, { error: 'ありません' });

            const raw = readBody(event);
            if (raw && typeof raw.website === 'string' && raw.website.trim() !== '') {
                log({ event: 'feedback_honeypot' });
                return reply(200, { ok: true });
            }
            const item = normalizeFeedback(raw);
            if (typeof item === 'string') return reply(400, { error: item });

            const at = now();
            const day = new Date(at).toISOString().slice(0, 10);
            const dayEnd = Math.floor(at / 1000) + 2 * DAY_SECONDS;
            // IP はそのまま置かず、日ごとに変わる印にする（その日の上限を数えるためだけ）
            const ipKey = ipKeyOf(event, day);
            if (!(await store.claimRate(`FBRATE#${day}#${ipKey}`, PER_IP_PER_DAY, dayEnd))
                || !(await store.claimRate(`FBRATE#${day}#all`, ALL_PER_DAY, dayEnd))) {
                return reply(429, { error: '今日はこれ以上送れません。あしたまたお試しください' });
            }

            const dedupeKey = sha256(`${item.game}\n${item.kind}\n${item.title}\n${item.body}`).slice(0, 32);
            // pk は時刻順に並ぶ（Issue にする順）。時刻が同じでも別になるよう、乱数を付ける
            const id = `${String(at).padStart(13, '0')}-${randomId()}`;
            // 本体と二度押しの印は、一緒に置く（本体の保存に失敗したのに印だけ残ると、送り直しが「受け付け済み」で消える）
            const stored = await store.putAllUnique([
                { pk: `FEEDBACK#${id}`, status: 'pending', ...item, createdAt: at, expiresAt: Math.floor(at / 1000) + PENDING_TTL_SECONDS },
                { pk: `FBDUP#${dedupeKey}`, expiresAt: Math.floor(at / 1000) + DAY_SECONDS }
            ]);
            if (!stored) return reply(200, { ok: true, duplicate: true });
            return reply(200, { ok: true });
        } catch (error) {
            log({ event: 'feedback_api_failed', method, path, error: error.name, message: error.message });
            return reply(500, { error: '受け付けられませんでした。あとでお試しください' });
        }
    };
}

// 手元のテスト用の保存先（DynamoFeedbackStore と同じ形）
export class MemoryFeedbackStore {
    constructor() { this.items = new Map(); }

    async claimRate(pk, limit, expiresAt) {
        return claimRateInMemory(this.items, pk, limit, expiresAt);
    }

    async putAllUnique(items) {
        if (items.some((item) => this.items.has(item.pk))) return false;
        for (const item of items) this.items.set(item.pk, structuredClone(item));
        return true;
    }
}
