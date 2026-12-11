/**
 * HTTP API（API Gateway → Lambda）の小さな手伝い。feedback・dex・stats の3つのハンドラーが共有する
 *   - corsHeaders / makeReply：返事の形と CORS の頭
 *   - readBody：本文を読む（base64・長さの上限・JSON）
 *   - ipKeyOf：IP をそのまま置かず、期間ごとに変わる印にする（上限を数えるためだけ）
 * 回数の上限の数え方は rate-limit.js
 */

import { createHash } from 'node:crypto';

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

export function corsHeaders(methods) {
    return {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': methods,
        'Access-Control-Allow-Headers': 'Content-Type'
    };
}

export function makeReply(headers) {
    return (statusCode, body) => ({ statusCode, headers, body: body === undefined ? '' : JSON.stringify(body) });
}

// 本文を読む（API Gateway は base64 で渡すことがある）。読めなければ null
// objectOnly: JSON のオブジェクトだけを受ける（配列・数・文字は null）
export function readBody(event, maxLength, { objectOnly = true } = {}) {
    let text = event.body ?? '';
    if (event.isBase64Encoded) text = Buffer.from(text, 'base64').toString('utf8');
    if (text.length > maxLength) return null;
    try {
        const body = JSON.parse(text || 'null');
        if (!objectOnly) return body;
        return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
    } catch {
        return null;
    }
}

export function ipKeyOf(event, period) {
    const ip = event.requestContext?.http?.sourceIp ?? event.requestContext?.identity?.sourceIp ?? 'unknown';
    return sha256(`${period}:${ip}`).slice(0, 24);
}
