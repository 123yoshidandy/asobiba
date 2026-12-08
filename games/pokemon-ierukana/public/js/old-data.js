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

// ---- 共有図鑑への取り込み（塊に分けて送る。shared-dex.js の importToDex・サーバーの POST /dex/import） ----
// 回答者名は塊ごとの表（names）に1回だけ載せ、回答は [図鑑番号, 名前の位置, 時刻（ミリ秒）] の配列にする（1件20文字ほど。150件で約3,500文字）
// 1つの塊は、DynamoDB の1回の更新（式は 4KB まで）に収まる大きさにする（server/src/dex.js）
export const IMPORT_CHUNK_SIZE = 150;      // 1つの塊の件数（サーバーの上限は IMPORT_MAX_ITEMS）
export const IMPORT_MAX_ITEMS = 200;       // サーバーが1つの塊で受け付ける件数の上限
export const IMPORT_MAX_NAMES = 32;        // 1つの塊の回答者名の数の上限
export const IMPORT_MAX_CHARS = 6000;      // 1つの塊の JSON の文字数の目安（サーバーの本文の上限 16KB に余裕を持たせる）
export const IMPORT_NAME_LENGTH = MAX_PLAYER_LENGTH;

// parseOldData の answers を、送る塊 { type: 'import', names, items } の配列に分ける
export function importChunks(answers, { size = IMPORT_CHUNK_SIZE } = {}) {
    const chunks = [];
    let names = [];
    let items = [];
    let chars = 0;
    const flush = () => {
        if (items.length > 0) chunks.push({ type: 'import', names, items });
        names = [];
        items = [];
        chars = 0;
    };
    for (const answer of answers) {
        const name = answer.player ?? '';
        const isNew = !names.includes(name);
        const cost = JSON.stringify([answer.no, names.length, answer.ts]).length + 1 + (isNew ? JSON.stringify(name).length + 1 : 0);
        if (items.length >= size || (isNew && names.length >= IMPORT_MAX_NAMES) || chars + cost > IMPORT_MAX_CHARS) flush();
        let index = names.indexOf(name);
        if (index < 0) {
            index = names.length;
            names.push(name);
            chars += JSON.stringify(name).length + 1;
        }
        items.push([answer.no, index, answer.ts]);
        chars += JSON.stringify(items.at(-1)).length + 1;
    }
    flush();
    return chunks;
}

// 新しい形を、書き出す JSON にする（scripts/convert-old-ierukana.mjs が使う）
export const serializeAnswers = answers => JSON.stringify({ format: 'pokemon-ierukana-answers', version: 1, answers }, null, 1);
