/**
 * 決まり字：まだ読まれていない歌の中で、1首に決まるまでの字数
 * 聞こえ方でそろえて数える（を＝お、ゐ＝い、ゑ＝え、語頭の「おほ」は「おお」、44番の「あふこ」は「おおこ」）。字数は変わらないので、画面の字にそのまま当てられる
 */

import { POEMS, poemOf } from './poems.js';

const keyOf = (poem) => (poem.upper + poem.lower).replace(/ /g, '')
    .replace(/^(あふこ|おほ)/, (head) => (head === 'おほ' ? 'おお' : 'おおこ')).replace(/を/g, 'お').replace(/ゐ/g, 'い').replace(/ゑ/g, 'え');
const KEYS = POEMS.map(keyOf);

export const ALL_NUMBERS = POEMS.map((poem) => poem.no);

// no の歌が、pool（番号の一覧）の中で1首に決まる字数
export function decidedLength(no, pool = ALL_NUMBERS) {
    const key = KEYS[no - 1];
    let length = 1;
    for (const other of pool) {
        if (other === no) continue;
        while (length < key.length && KEYS[other - 1].startsWith(key.slice(0, length))) length++;
    }
    return length;
}

// 画面に出す決まり字（100首の中で）
export const kimariji = (no) => poemOf(no).upper.replace(/ /g, '').slice(0, decidedLength(no));

// 決まり字の表の並び（聞こえ方の五十音順）
export const byKimariji = () => [...ALL_NUMBERS].sort((a, b) => KEYS[a - 1].localeCompare(KEYS[b - 1], 'ja'));
export const headOf = (no) => KEYS[no - 1][0];
