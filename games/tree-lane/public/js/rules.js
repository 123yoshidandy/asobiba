/**
 * 木の札・庭・点の数え方（DOM に依存しない）
 * 札は「種類×8＋（数字−1）」。庭は [{ card, x, y }]
 */

export const SPECIES = ['桜', '楓', '松', '柳', '梅', '銀杏', '椿', '藤', '桐', '杉'];
export const NUMBERS = 8;
export const speciesCount = (players) => (players === 2 ? 6 : players === 3 ? 8 : 10);

export const speciesOf = (card) => Math.floor(card / NUMBERS);
export const numberOf = (card) => (card % NUMBERS) + 1;
export const cardName = (card) => `${SPECIES[speciesOf(card)]}${numberOf(card)}`;

const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const key = (x, y) => `${x},${y}`;

// 置ける場所。庭が空なら (0,0) だけ
export function openSlots(garden) {
    if (!garden.length) return [{ x: 0, y: 0 }];
    const used = new Set(garden.map(c => key(c.x, c.y)));
    const slots = new Map();
    for (const c of garden) {
        for (const [dx, dy] of STEPS) {
            const x = c.x + dx;
            const y = c.y + dy;
            if (!used.has(key(x, y))) slots.set(key(x, y), { x, y });
        }
    }
    return [...slots.values()];
}

// 道の点。cards は始めから順
export function pathPoints(cards) {
    const same = cards.every(c => speciesOf(c) === speciesOf(cards[0]));
    return cards.length + (same && cards.length >= 4 ? cards.length : 0)
        + (numberOf(cards[0]) === 1 ? 1 : 0) + (numberOf(cards[cards.length - 1]) === 8 ? 2 : 0);
}

// 種類ごとの、いちばん高い道 { points, cards }（なければ points 0）
export function bestPaths(garden, count) {
    const at = new Map(garden.map(c => [key(c.x, c.y), c]));
    const best = Array.from({ length: count }, () => ({ points: 0, cards: [] }));
    const path = [];
    const walk = (cell, species) => {
        path.push(cell.card);
        if (path.length >= 2 && speciesOf(cell.card) === species) {
            const points = pathPoints(path);
            if (points > best[species].points) best[species] = { points, cards: [...path] };
        }
        for (const [dx, dy] of STEPS) {
            const next = at.get(key(cell.x + dx, cell.y + dy));
            if (next && numberOf(next.card) > numberOf(cell.card)) walk(next, species);
        }
        path.pop();
    };
    for (const cell of garden) {
        const species = speciesOf(cell.card);
        if (species < count) walk(cell, species);
    }
    return best;
}

// 手札の、種類ごとの数字の合計（相手の1があると、8は0になる）。rights[席][種類] = 点にできるか
export function scoringRights(hands, count) {
    const sums = hands.map(() => Array(count).fill(0));
    const holds = hands.map(() => Array(count).fill(false));
    for (let s = 0; s < count; s++) {
        hands.forEach((hand, i) => {
            const mine = hand.filter(c => speciesOf(c) === s);
            holds[i][s] = mine.length > 0;
            const blocked = hands.some((other, j) => j !== i && other.includes(s * NUMBERS));
            sums[i][s] = mine.reduce((sum, c) => sum + (numberOf(c) === 8 && blocked ? 0 : numberOf(c)), 0);
        });
    }
    return hands.map((_, i) => Array.from({ length: count }, (_, s) => {
        const holders = hands.map((__, j) => j).filter(j => holds[j][s]);
        if (!holders.length) return true;
        return holds[i][s] && sums[i][s] === Math.max(...holders.map(j => sums[j][s]));
    }));
}
