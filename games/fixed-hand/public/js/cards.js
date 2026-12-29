/**
 * SCOUTの札と組の決まり（DOM に依存しない）
 * 札は上下に2つの数を持つ。1枚は「札の番号×2＋向き」の数で表し、向きが1なら大きいほうの数が上
 */

export const PAIRS = [];
for (let a = 1; a <= 10; a++) for (let b = a + 1; b <= 10; b++) PAIRS.push([a, b]);

export const idOf = (card) => card >> 1;
export const topOf = (card) => PAIRS[card >> 1][card & 1];
export const bottomOf = (card) => PAIRS[card >> 1][1 - (card & 1)];
export const turned = (card) => card ^ 1;
export const cardName = (card) => `${topOf(card)}（下は${bottomOf(card)}）`;

// 人数ごとに使う札：3人は10を含む札を抜き（36枚）、4人は9と10の札を抜く（44枚）。5人は45枚すべて
export function deckIds(count) {
    return PAIRS.map((_, id) => id).filter((id) => {
        const [a, b] = PAIRS[id];
        if (count === 3) return b !== 10;
        if (count === 4) return !(a === 9 && b === 10);
        return true;
    });
}

// 上の数の並びが組になるなら { length, same（同じ数の組か）, high }。ならなければ null
export function comboOf(values) {
    const length = values.length;
    if (!length) return null;
    const same = values.every(v => v === values[0]);
    if (!same) {
        const step = values[1] - values[0];
        if (Math.abs(step) !== 1 || values.some((v, i) => i && v - values[i - 1] !== step)) return null;
    }
    return { length, same, high: Math.max(...values) };
}

// combo が場の組（null は場が空）より強いか：枚数、同じ数の組、数の大きさ、の順に比べる
export function beats(combo, table) {
    if (!combo) return false;
    if (!table) return true;
    if (combo.length !== table.length) return combo.length > table.length;
    if (combo.same !== table.same) return combo.same;
    return combo.high > table.high;
}

export const comboOfCards = (cards) => comboOf(cards.map(topOf));

// 手札から出せる、場より強い組の一覧 { start, count }
// CPU の読みが何度も引くので、札を切り出さずに、1枚ずつ伸ばして調べる（組の条件は comboOf と同じ）
export function showsOf(hand, table) {
    const on = table.length ? comboOfCards(table) : null;
    const list = [];
    for (let start = 0; start < hand.length; start++) {
        let previous = topOf(hand[start]);
        let step = 0;
        let high = previous;
        for (let end = start; end < hand.length; end++) {
            if (end > start) {
                const value = topOf(hand[end]);
                const d = value - previous;
                if (end === start + 1) {
                    if (d !== 0 && d !== 1 && d !== -1) break;
                    step = d;
                } else if (d !== step) break;
                previous = value;
                if (value > high) high = value;
            }
            const length = end - start + 1;
            if (!on || beats({ length, same: length === 1 || step === 0, high }, on)) list.push({ start, count: length });
        }
    }
    return list;
}
