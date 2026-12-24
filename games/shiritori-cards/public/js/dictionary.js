/**
 * 言葉の一覧を、しりとりで引ける形にする（3文字以上の言葉だけ）
 */

import { WORDS } from './words.js';
import { headOf, tailOf } from './kana.js';

export const MIN_LENGTH = 3;

const LONG_WORDS = WORDS.filter((word) => [...word].length >= MIN_LENGTH);
const KNOWN = new Set(LONG_WORDS);
const INDEX = new Map();   // '始め終わり' → 言葉の配列
for (const word of LONG_WORDS) {
    const key = headOf(word) + tailOf(word);
    if (!INDEX.has(key)) INDEX.set(key, []);
    INDEX.get(key).push(word);
}

export const isWord = (word) => KNOWN.has(word);
export const wordsFor = (head, tail) => INDEX.get(head + tail) ?? [];
