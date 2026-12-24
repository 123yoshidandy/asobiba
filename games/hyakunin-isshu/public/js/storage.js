/**
 * localStorage の読み書き（safe-storage.js）。同じオリジンを共有するので、キーに接頭辞を付ける
 *   hyakunin-isshu.save      途中の対局
 *   hyakunin-isshu.settings  タイトルの選択
 *   hyakunin-isshu.weak      苦手な札（番号 → 重み）
 *   hyakunin-isshu.sound     音の ON/OFF（music.js）
 */

import { loadJson, saveJson } from './safe-storage.js';

const PREFIX = 'hyakunin-isshu.';

export const load = (key, fallback = null) => loadJson(PREFIX + key, fallback);
export const save = (key, value) => saveJson(PREFIX + key, value);

export const MAX_WEIGHT = 5;

// 苦手な札の番号（重いものから）
export function weakNumbers(weak = load('weak', {})) {
    return Object.entries(weak ?? {}).filter(([, weight]) => weight > 0)
        .sort((a, b) => b[1] - a[1]).map(([no]) => Number(no));
}

// 出来事から、苦手な札の重みを直した新しい表を返す。seat は自分の席
// 正しく取れば -1、お手つきは読まれていた歌に +1、自分の知っているはずの場の札が流れれば +1
export function updateWeak(weak, events, seat) {
    const next = { ...weak };
    const add = (no, value) => {
        const weight = Math.min(MAX_WEIGHT, (next[no] ?? 0) + value);
        if (weight > 0) next[no] = weight;
        else delete next[no];
    };
    const faulted = new Set();
    for (const event of events) {
        if (event.type === 'fault' && event.seat === seat) faulted.add(event.read);
        if (event.type === 'take') {
            if (event.seat !== seat) add(event.no, 1);
            else add(event.no, faulted.has(event.read) ? 1 : -1);
        }
        if (event.type === 'miss' && event.onField && event.no) add(event.no, 1);
    }
    return next;
}
