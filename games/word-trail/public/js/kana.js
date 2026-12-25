/**
 * かなの扱い：盤の字は清音だけにし、濁点・半濁点・小さい字の言葉は、元の字でつなぐ
 */

const SMALL = { ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', っ: 'つ', ゃ: 'や', ゅ: 'ゆ', ょ: 'よ', ゎ: 'わ' };

export function normalizeWord(word) {
    return [...word.normalize('NFD').replace(/[\u3099\u309A]/g, '')].map(ch => SMALL[ch] ?? ch).join('');
}
