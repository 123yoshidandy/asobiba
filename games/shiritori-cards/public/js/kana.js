/**
 * かなの扱い（濁点・半濁点・小さい字は、同じ字として扱う）
 */

const SMALL = { ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', っ: 'つ', ゃ: 'や', ゅ: 'ゆ', ょ: 'よ', ゎ: 'わ' };

export const LONG = 'ー';

export function normalizeChar(ch) {
    const plain = ch.normalize('NFD').replace(/[\u3099\u309A]/g, '');
    return SMALL[plain] ?? plain;
}

export const normalizeWord = (word) => [...word].map(normalizeChar).join('');

// 入力をそろえる：前後の空白を取り、カタカナはひらがなにする
export function toHiragana(text) {
    return String(text ?? '').normalize('NFKC').trim().replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

export const isKana = (word) => /^[ぁ-ゖー]+$/.test(word);

// しりとりの始めの字
export const headOf = (word) => normalizeChar([...word][0]);

// しりとりの終わりの字（「ー」で終わる言葉は、その前の字）
export function tailOf(word) {
    const chars = [...word];
    while (chars.length > 1 && chars.at(-1) === LONG) chars.pop();
    return normalizeChar(chars.at(-1));
}
