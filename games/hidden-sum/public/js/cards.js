/**
 * 札（36枚）と合計の数え方
 * 数の札は整数。特別な札は 's0'（0。この回のあと山を混ぜ直す）・'?'（山から引き直す）・'max'（いちばん大きい数を0に）・'x2'（合計を2倍）
 */
const COUNTS = [[20, 1], [15, 2], [10, 3], [5, 4], [4, 4], [3, 4], [2, 4], [1, 4], [0, 3], ['s0', 1], [-5, 2], [-10, 1], ['?', 1], ['max', 1], ['x2', 1]];

export const DECK = COUNTS.flatMap(([card, n]) => Array(n).fill(card));
export const numberOf = (card) => (typeof card === 'number' ? card : 0);
export const cardName = (card) => ({ s0: '0★', '?': '？', max: '最大→0', x2: '×2' }[card] ?? String(card));

/**
 * 場の札の合計。'?' は draw() で引いた数の札に替える（特別な札が出たら引き直す。s0 は 0）
 * 順番は、? → 最大→0 → ×2
 */
export function totalOf(cards, draw) {
    const values = [];
    const drawn = [];
    for (const card of cards) {
        if (card !== '?') continue;
        for (;;) {
            const next = draw?.();
            if (next === undefined || next === null) break;
            drawn.push(next);
            if (typeof next === 'number' || next === 's0') {
                values.push(numberOf(next));
                break;
            }
        }
    }
    for (const card of cards) if (typeof card === 'number' || card === 's0') values.push(numberOf(card));
    if (cards.includes('max') && values.length) values[values.indexOf(Math.max(...values))] = 0;
    const sum = values.reduce((a, b) => a + b, 0);
    return { total: cards.includes('x2') ? sum * 2 : sum, drawn };
}
