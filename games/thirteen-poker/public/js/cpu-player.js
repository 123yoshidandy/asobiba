/**
 * CPU・ヒント・おまかせの並べ方。自分の13枚だけを使う（ほかの人の手札はのぞかない）
 * 読みの量は、試す相手の手の数で決める（時間では切らない）。乱数はシード・局・席から作る（ゲームの乱数は使わない）
 */

import { createRandom, shuffle } from './random.js';
import { CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';
import { DECK, valueOf, comparePair, royaltyOf, SWEEP } from './hands.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const PROFILES = {
    easy: { id: 'easy' },
    normal: { id: 'normal' },
    strong: { id: 'strong', candidates: 60, samples: 80 }
};
export const normalizeLevel = createNormalizeLevel();

// 13枚の中の k 枚の組を、ビットの集まりで作る
const combos = (k, n = 13) => {
    const out = [];
    const walk = (from, left, mask) => {
        if (!left) return out.push(mask);
        for (let i = from; i <= n - left; i++) walk(i + 1, left - 1, mask | (1 << i));
        return undefined;
    };
    walk(0, k, 0);
    return out;
};
const FIVES = combos(5);
const THREES = combos(3);
const ALL = (1 << 13) - 1;
const pickCards = (cards, mask) => cards.filter((_, i) => mask & (1 << i));

// 役の強さの表と、正しい分け方を全部たどる
function eachArrangement(cards, visit) {
    const five = new Map(FIVES.map(m => [m, valueOf(pickCards(cards, m))]));
    const three = new Map(THREES.map(m => [m, valueOf(pickCards(cards, m))]));
    for (const back of FIVES) {
        const vb = five.get(back);
        const rest = ALL ^ back;
        for (let middle = rest; middle; middle = (middle - 1) & rest) {
            const vm = five.get(middle);
            if (vm === undefined || vm > vb) continue;
            const front = rest ^ middle;
            const vf = three.get(front);
            if (vf <= vm) visit(front, middle, back, vf, vm, vb);
        }
    }
}

// 段ごとの「この強さなら、相手の段に勝てる割合」の目安（多くの配りの並べ方から作った表）
const TABLE = [
    [[0, 0], [469575, 0.02], [584550, 0.1], [641925, 0.2], [692775, 0.3], [746550, 0.4], [753975, 0.5], [1134000, 0.6], [1346625, 0.7], [1414125, 0.8], [1488375, 0.9], [1512000, 0.97], [3037500, 1]],
    [[0, 0], [747947, 0.02], [1348260, 0.1], [1678950, 0.2], [1891800, 0.3], [1996875, 0.4], [2089575, 0.5], [2201175, 0.6], [2663325, 0.7], [3341250, 0.8], [3594375, 0.9], [4443393, 0.97], [6834376, 1]],
    [[0, 0], [1995525, 0.02], [2511450, 0.1], [3391875, 0.2], [3594375, 0.3], [3746250, 0.4], [4389620, 0.5], [4493793, 0.6], [4545127, 0.7], [4775625, 0.8], [5170500, 0.9], [5899500, 0.97], [6834376, 1]]
];
const chance = (row, value) => {
    const table = TABLE[row];
    for (let i = 1; i < table.length; i++) {
        const [v1, p1] = table[i];
        if (value <= v1) {
            const [v0, p0] = table[i - 1];
            return p0 + (p1 - p0) * (value - v0) / (v1 - v0);
        }
    }
    return 1;
};

function estimate(values, bonus) {
    const p = values.map((v, i) => chance(i, v));
    let score = p.reduce((sum, x, i) => sum + (2 * x - 1) + (bonus ? x * royaltyOf(i, values[i]) : 0), 0);
    score += SWEEP * (p[0] * p[1] * p[2] - (1 - p[0]) * (1 - p[1]) * (1 - p[2]));
    return score;
}

const toRows = (cards, masks) => masks.map(m => pickCards(cards, m).sort((a, b) => DECK.indexOf(b) - DECK.indexOf(a)));

// 目安の点がいちばん高い分け方から順に count 個
function topArrangements(cards, bonus, count) {
    const top = [];
    eachArrangement(cards, (f, m, b, vf, vm, vb) => {
        const score = estimate([vf, vm, vb], bonus);
        if (top.length === count && score <= top[count - 1].score) return;
        let at = top.length;
        while (at > 0 && top[at - 1].score < score) at--;
        top.splice(at, 0, { score, masks: [f, m, b], values: [vf, vm, vb] });
        if (top.length > count) top.pop();
    });
    return top;
}

export const autoArrange = (cards, bonus = true) => toRows(cards, topArrangements(cards, bonus, 1)[0].masks);

// 後の段を最強に、次に中の段を最強に、と順に取る（必ず正しい並びになる）
export function greedyArrange(cards) {
    let back = 0;
    let best = -1;
    for (const m of FIVES) {
        const v = valueOf(pickCards(cards, m));
        if (v > best) [best, back] = [v, m];
    }
    let middle = 0;
    best = -1;
    for (const m of FIVES) {
        if (m & back) continue;
        const v = valueOf(pickCards(cards, m));
        if (v > best) [best, middle] = [v, m];
    }
    return toRows(cards, [ALL ^ back ^ middle, middle, back]);
}

function randomArrange(cards, rand) {
    const all = [];
    eachArrangement(cards, (f, m, b) => all.push([f, m, b]));
    return toRows(cards, all[Math.floor(rand() * all.length)]);
}

// 目安の高い候補を、見えない札から作った相手の手と実際に勝負させて選ぶ
function readingArrange(cards, bonus, profile, rand) {
    const unseen = DECK.filter(c => !cards.includes(c));
    const rivals = Array.from({ length: profile.samples }, () => greedyArrange(shuffle([...unseen], rand).slice(0, 13)).map(valueOf));
    let best = null;
    for (const candidate of topArrangements(cards, bonus, profile.candidates)) {
        const total = rivals.reduce((sum, rival) => sum + comparePair(candidate.values, rival, bonus).points, 0) / rivals.length;
        // 読みの揺れをならすために、目安も少し混ぜる
        const score = total + candidate.score;
        if (!best || score > best.score) best = { score, masks: candidate.masks };
    }
    return toRows(cards, best.masks);
}

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.round * 31 + seat + 1, 0x9e3779b1)) >>> 0);

export const cpuActors = (game) => game.actors().filter(s => game.players[s].isCPU);

export function chooseCommand(game, seat, profile) {
    if (game.phase === 'show') return { type: 'next' };
    const cards = game.hands[seat];
    const bonus = game.options.bonus === 'on';
    const rand = cpuRandom(game, seat);
    if (profile.id === 'easy') return { type: 'set', rows: randomArrange(cards, rand) };
    if (profile.id === 'normal') return { type: 'set', rows: greedyArrange(cards) };
    return { type: 'set', rows: readingArrange(cards, bonus, profile, rand) };
}

// ヒント：操作が要らない席は null。強さは固定
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    return chooseCommand(game, seat, PROFILES.strong);
}

export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (seat === undefined) return false;
    return game.applyCommand(seat, chooseCommand(game, seat, profile));
}
