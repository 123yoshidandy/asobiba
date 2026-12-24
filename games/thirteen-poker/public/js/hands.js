/**
 * ポーカーの役の強さと、13枚の分け方の決まり。DOM に依存しない
 * 札は「数字＋マーク」の2字（例：'AS'・'TD'）。役の強さは、大きいほど強い1つの数にする
 */

export const RANKS = '23456789TJQKA';
export const SUITS = 'SHDC';
export const DECK = [...RANKS].flatMap(r => [...SUITS].map(s => r + s));
export const rankOf = (card) => RANKS.indexOf(card[0]) + 2;
export const suitOf = (card) => card[1];
export const rankLabel = (card) => (card[0] === 'T' ? '10' : card[0]);

export const ROWS = [{ name: '前', size: 3 }, { name: '中', size: 5 }, { name: '後', size: 5 }];
export const CATEGORY_NAMES = ['役なし', 'ワンペア', 'ツーペア', 'スリーカード', 'ストレート', 'フラッシュ', 'フルハウス', 'フォーカード', 'ストレートフラッシュ'];

// 数字を「枚数の多い順・大きい順」に並べて、5桁の15進数にする（3枚の手は、残りの桁を0にするので、同じ出だしの5枚より弱い）
export function valueOf(cards) {
    const counts = new Map();
    cards.forEach(c => counts.set(rankOf(c), (counts.get(rankOf(c)) ?? 0) + 1));
    const groups = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    let ranks = groups.map(g => g[0]);
    const shape = groups.map(g => g[1]).join('');
    let cat = shape === '41' ? 7 : shape === '32' ? 6 : shape.startsWith('3') ? 3 : shape.startsWith('22') ? 2 : shape.startsWith('2') ? 1 : 0;
    if (cards.length === 5 && shape === '11111') {
        const flush = cards.every(c => suitOf(c) === suitOf(cards[0]));
        const wheel = ranks[0] === 14 && ranks[1] === 5;
        const straight = wheel || ranks[0] - ranks[4] === 4;
        if (wheel) ranks = [5];
        if (straight) ranks = [ranks[0]];
        if (straight && flush) cat = 8;
        else if (flush) cat = 5;
        else if (straight) cat = 4;
    }
    let value = cat;
    for (let i = 0; i < 5; i++) value = value * 15 + (ranks[i] ?? 0);
    return value;
}

export const categoryOf = (value) => Math.floor(value / 15 ** 5);
export const handName = (cards) => CATEGORY_NAMES[categoryOf(valueOf(cards))];

// 反則の理由（正しい並べ方なら null）。rows は [前3枚, 中5枚, 後5枚]
export function foulReason(rows) {
    const [front, middle, back] = rows.map(valueOf);
    const why = (a, b, va, vb) => (categoryOf(va) !== categoryOf(vb)
        ? `${a}の段（${CATEGORY_NAMES[categoryOf(va)]}）が、${b}の段（${CATEGORY_NAMES[categoryOf(vb)]}）より強くなっています`
        : `${a}の段と${b}の段は同じ${CATEGORY_NAMES[categoryOf(va)]}ですが、${a}の段の数字のほうが大きくなっています`);
    if (front > middle) return why('前', '中', front, middle);
    if (middle > back) return why('中', '後', middle, back);
    return null;
}

// 役の加点（その段に勝ったときに足す）
export function royaltyOf(row, value) {
    const cat = categoryOf(value);
    if (row === 0) return cat === 3 ? 3 : 0;
    if (row === 1) return cat === 6 ? 1 : cat === 7 ? 6 : cat === 8 ? 8 : 0;
    return cat === 7 ? 3 : cat === 8 ? 4 : 0;
}

export const SWEEP = 3;

// 2人の勝負。a から見た点（相手は同じ点を失う）。values は段ごとの強さ
export function comparePair(a, b, bonus = true) {
    const rows = a.map((v, i) => Math.sign(v - b[i]));
    let points = 0;
    rows.forEach((sign, i) => {
        if (sign) points += sign * (1 + (bonus ? royaltyOf(i, sign > 0 ? a[i] : b[i]) : 0));
    });
    const sweep = rows.every(s => s > 0) ? 1 : rows.every(s => s < 0) ? -1 : 0;
    return { rows, sweep, points: points + sweep * SWEEP };
}
