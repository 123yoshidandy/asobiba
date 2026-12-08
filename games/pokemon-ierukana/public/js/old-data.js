/**
 * 旧版（Google スプレッドシート版）のデータの取り込み。DOM に触れない純粋な関数
 *
 * 旧版は GET ?room=<部屋> で { ok, room, answers: [{ no, player, ts }] } を返していた（ts は ISO 8601 の文字列）。
 * その JSON（か、answers の配列だけ）を、新しい形 [{ no, player, ts（ミリ秒） }] に直す。
 * 新しい形をそのまま書き出した JSON（ts が数）も読める。
 */

import { POKEDEX } from './pokedex.js';

const MAX_PLAYER_LENGTH = 20;
const MAX_NO = POKEDEX.length;

// 文字列か、読み込み済みの値から、回答の配列を取り出す。形が違えば Error
function answersOf(input) {
    const data = typeof input === 'string' ? JSON.parse(input) : input;
    const list = Array.isArray(data) ? data : data?.answers;
    if (!Array.isArray(list)) throw new Error('回答の一覧（answers）が見つかりません');
    return list;
}

// 旧データ → 新しい形。図鑑番号が正しくないものは invalid、同じ番号は先に答えたほうを残して duplicate に数える
export function parseOldData(input) {
    const list = answersOf(input);
    let invalid = 0;
    const entries = [];
    for (const item of list) {
        const no = Number(item?.no);
        const ts = typeof item?.ts === 'number' ? item.ts : Date.parse(item?.ts);
        if (!Number.isInteger(no) || no < 1 || no > MAX_NO || !Number.isFinite(ts)) {
            invalid += 1;
            continue;
        }
        entries.push({ no, player: String(item.player ?? '').trim().slice(0, MAX_PLAYER_LENGTH), ts });
    }
    entries.sort((a, b) => a.ts - b.ts);
    const seen = new Set();
    const answers = entries.filter(entry => {
        if (seen.has(entry.no)) return false;
        seen.add(entry.no);
        return true;
    });
    return { answers, invalid, duplicate: entries.length - answers.length };
}

// 新しい形を、書き出す JSON にする（scripts/convert-old-ierukana.mjs が使う）
export const serializeAnswers = answers => JSON.stringify({ format: 'pokemon-ierukana-answers', version: 1, answers }, null, 1);
