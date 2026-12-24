/**
 * 札と7色の決まり（DOM に依存しない）
 * 札は 0〜48。色は 0=赤〜6=紫、数字は 1〜7。強さは「数字、同じなら赤に近いほう」
 */

export const COLORS = ['赤', '橙', '黄', '緑', '青', '藍', '紫'];
export const RULE_TEXTS = ['いちばん大きい札', '同じ数字の枚数', '同じ色の枚数', '偶数の枚数', '違う色の数', '連続する数字の長さ', '4より小さい札の枚数'];
export const DECK = Array.from({ length: 49 }, (_, i) => i);

export const colorOf = (card) => Math.floor(card / 7);
export const numberOf = (card) => (card % 7) + 1;
export const power = (card) => numberOf(card) * 7 + (6 - colorOf(card));
export const cardName = (card) => `${COLORS[colorOf(card)]}${numberOf(card)}`;

const strongest = (cards) => cards.reduce((a, b) => (power(b) > power(a) ? b : a));

// 枚数の多い組（同じ枚数なら、強い札のある組）
function biggestGroup(cards, keyOf) {
    const groups = new Map();
    for (const c of cards) {
        if (!groups.has(keyOf(c))) groups.set(keyOf(c), []);
        groups.get(keyOf(c)).push(c);
    }
    let best = [];
    for (const g of groups.values()) {
        if (g.length > best.length || (g.length === best.length && power(strongest(g)) > power(strongest(best)))) best = g;
    }
    return best;
}

function longestRun(cards) {
    const byNumber = new Map();
    for (const c of cards) {
        const n = numberOf(c);
        if (!byNumber.has(n) || power(c) > power(byNumber.get(n))) byNumber.set(n, c);
    }
    let best = [];
    let run = [];
    for (let n = 1; n <= 8; n++) {
        if (byNumber.has(n)) run.push(byNumber.get(n));
        else {
            // 同じ長さなら、大きい数字の並びを取る
            if (run.length >= best.length && run.length) best = run;
            run = [];
        }
    }
    return best;
}

// その決まりで数える札
export function counted(palette, rule) {
    if (!palette.length) return [];
    switch (rule) {
        case 0: return [strongest(palette)];
        case 1: return biggestGroup(palette, numberOf);
        case 2: return biggestGroup(palette, colorOf);
        case 3: return palette.filter(c => numberOf(c) % 2 === 0);
        case 4: {
            const best = new Map();
            for (const c of palette) if (!best.has(colorOf(c)) || power(c) > power(best.get(colorOf(c)))) best.set(colorOf(c), c);
            return [...best.values()];
        }
        case 5: return longestRun(palette);
        default: return palette.filter(c => numberOf(c) < 4);
    }
}

// 大きいほど強い点。数える札がなければ 0
export function score(palette, rule) {
    const cards = counted(palette, rule);
    return cards.length ? cards.length * 100 + power(strongest(cards)) : 0;
}

// seat が、残っている人の中でただ1人の首位か。palettes は席の順、out の席は null
export function isLeading(palettes, seat, rule) {
    const mine = score(palettes[seat], rule);
    return mine > 0 && palettes.every((p, i) => i === seat || !p || score(p, rule) < mine);
}

/**
 * 番の人の打てる手（首位になれるものだけ）。[{ palette, canvas }]（使わないほうは null）
 */
export function legalPlays(hand, palettes, seat, rule) {
    const plays = [];
    const mine = palettes[seat];
    const others = palettes.filter((p, i) => i !== seat && p);
    const bar = Array.from({ length: 7 }, (_, r) => others.reduce((m, p) => Math.max(m, score(p, r)), 0));
    const wins = (cards, r) => score(cards, r) > bar[r];
    for (const card of hand) {
        const added = [...mine, card];
        if (wins(added, rule)) plays.push({ palette: card, canvas: null });
        if (wins(mine, colorOf(card))) plays.push({ palette: null, canvas: card });
        for (const other of hand) {
            if (other !== card && wins(added, colorOf(other))) plays.push({ palette: card, canvas: other });
        }
    }
    return plays;
}
