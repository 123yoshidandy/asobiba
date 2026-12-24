/**
 * 取り札の字の並べ方（下の句を、右から3行の縦書きに分ける）
 */

export function columnsOf(lower) {
    const chars = [...lower.replace(/ /g, '')];
    const size = Math.ceil(chars.length / 3);
    return [0, 1, 2].map((i) => chars.slice(i * size, (i + 1) * size).join(''));
}

export const torifuda = (lower) => columnsOf(lower).map((text) => `<span>${text}</span>`).join('');
