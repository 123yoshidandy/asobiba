/**
 * 言葉の一覧を、盤の字（濁点・小さい字をそろえた形）で引けるようにする（2文字以上）
 */

import { WORDS } from './words.js';
import { normalizeWord } from './kana.js';

const INDEX = new Map();   // 盤の字の並び → もとの言葉の配列
for (const word of WORDS) {
    const key = normalizeWord(word);
    if (!INDEX.has(key)) INDEX.set(key, []);
    INDEX.get(key).push(word);
}

export const KEYS = [...INDEX.keys()];
export const isWord = (key) => INDEX.has(key);
// 表示に使うもとの言葉（同じ並びは2つまで）
export const textOf = (key) => (INDEX.get(key) ?? [key]).slice(0, 2).join('・');
