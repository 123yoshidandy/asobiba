/**
 * 手札から、課題を満たす組を探す（DOM に依存しない）
 * analyze：足りない枚数がいちばん少ない組み方と、ほしい札の種類
 * findContracts：いま出せる組み方（札の番号の配列の配列）
 */

import { SUITS, RANK_CHARS, CONTRACTS, isJoker, rankOf, runShapes, contiguous, sortCards } from './rules.js';

const KEYS = SUITS.flatMap(s => [...RANK_CHARS].map(r => r + s));
const INDEX = new Map(KEYS.map((k, i) => [k, i]));
const keyIndex = (suit, value) => SUITS.indexOf(suit) * 13 + ((value - 1) % 13);

function countHand(hand) {
    const counts = new Array(52).fill(0);
    let jokers = 0;
    for (const card of hand) {
        if (isJoker(card)) jokers++;
        else counts[INDEX.get(card.slice(0, 2))]++;
    }
    return { counts, jokers };
}

function candidates(counts) {
    const runs = [];
    for (const suit of SUITS) {
        for (let low = 1; low <= 11; low++) {
            const slots = [0, 1, 2, 3].map(i => keyIndex(suit, low + i));
            if (slots.some(k => counts[k] > 0)) runs.push({ type: 'run', suit, low, slots });
        }
    }
    const sets = [];
    for (let r = 0; r < 13; r++) {
        const suits = [0, 1, 2, 3].map(s => s * 13 + r);
        if (suits.some(k => counts[k] > 0)) sets.push({ type: 'set', rank: r + 1, suits });
    }
    // 手札に1枚もない組も、1つは候補に入れる
    runs.push({ type: 'run', suit: 'S', low: 1, slots: [0, 1, 2, 3], empty: true });
    sets.push({ type: 'set', rank: 1, suits: [0, 13, 26, 39], empty: true });
    // その組だけで足りない枚数（alone）の少ない順に調べる（打ち切りが早くなる）
    for (const run of runs) run.alone = run.empty ? 4 : run.slots.filter(k => counts[k] === 0).length;
    for (const set of sets) set.alone = set.empty ? 3 : Math.max(0, 3 - set.suits.reduce((n, k) => n + counts[k], 0));
    runs.sort((a, b) => a.alone - b.alone);
    sets.sort((a, b) => a.alone - b.alone);
    return { runs, sets };
}

// 1つの組に本物の札を割り当てる。足りない枚数を返し、使った札を taken に積む
function take(cand, work, taken, wanted) {
    if (cand.type === 'run') {
        let missing = 0;
        for (const k of cand.slots) {
            if (work[k] > 0) {
                work[k]--;
                taken.push(k);
            } else {
                missing++;
                wanted.push(k);
            }
        }
        return missing;
    }
    let got = 0;
    for (const k of cand.suits) {
        while (got < 3 && work[k] > 0) {
            work[k]--;
            taken.push(k);
            got++;
        }
    }
    if (got < 3) wanted.push(...cand.suits);
    return 3 - got;
}

// すべての組み方を調べて、足りない枚数の少ないものに visit を呼ぶ
function search(hand, contract, visit) {
    const { counts, jokers } = countHand(hand);
    const { runs, sets } = candidates(counts);
    const [setCount, runCount] = contract;
    const slots = [...Array(runCount).fill(runs), ...Array(setCount).fill(sets)];
    const work = [...counts];
    const chosen = [];
    let best = Infinity;
    const walk = (depth, from, missing, fillable, wanted) => {
        const miss = missing - Math.min(jokers, fillable);
        // 残りの組が全部そろっても、これより良くならなければ打ち切る
        if (missing - jokers > best) return;
        if (depth === slots.length) {
            if (miss <= best) {
                best = miss;
                visit(miss, chosen, wanted);
            }
            return;
        }
        const list = slots[depth];
        const same = depth > 0 && slots[depth - 1] === list;
        let remaining = 0;
        while (slots[depth + remaining] === list) remaining++;
        for (let i = same ? from : 0; i < list.length; i++) {
            const cand = list[i];
            // 同じ種類の残りの組は、これ以降の候補から選ぶので、これより足りなくはならない
            if (missing + cand.alone * remaining - jokers > best) break;
            if (cand.type === 'run' && chosen.some(c => c.cand.type === 'run' && c.cand.suit === cand.suit && Math.abs(c.cand.low - cand.low) === 4)) continue;
            const taken = [];
            const want = [];
            const short = take(cand, work, taken, want);
            chosen.push({ cand, taken, short });
            walk(depth + 1, i, missing + short, fillable + Math.min(short, cand.type === 'run' ? 2 : 1), [...wanted, ...want]);
            chosen.pop();
            for (const k of taken) work[k]++;
        }
    };
    walk(0, 0, 0, 0, []);
}

export function analyze(hand, round) {
    let best = Infinity;
    let wanted = new Set();
    let used = [];
    search(hand, CONTRACTS[round - 1], (miss, chosen, want) => {
        if (miss < used.miss || used.miss === undefined) {
            wanted = new Set();
            used = chosen.flatMap(c => c.taken);
            used.miss = miss;
        }
        best = miss;
        for (const k of want) wanted.add(KEYS[k]);
    });
    return { miss: best, wanted, used: used.map(k => KEYS[k]) };
}

// 組み方を、札の番号の配列にする。作れなければ null
function assemble(hand, chosen) {
    const pool = [...hand];
    const pick = (test) => {
        const i = pool.findIndex(test);
        return i < 0 ? null : pool.splice(i, 1)[0];
    };
    const groups = chosen.map(c => ({ cand: c.cand, cards: c.taken.map(k => pick(card => !isJoker(card) && card.startsWith(KEYS[k]))) }));
    for (const g of groups) {
        const size = g.cand.type === 'run' ? 4 : 3;
        while (g.cards.length < size) {
            const joker = pick(isJoker);
            if (!joker) return null;
            g.cards.push(joker);
        }
    }
    return groups.map(g => g.cards);
}

// 最後の回：手札を全部使って、4枚以上の続きを3つ
function findOut(hand) {
    const naturals = sortCards(hand.filter(c => !isJoker(c)));
    const jokers = hand.filter(isJoker);
    const chosen = [];
    const walk = (rest, jokersLeft, runsLeft) => {
        if (runsLeft === 0) return rest.length === 0 && jokersLeft.length === 0;
        if (rest.length === 0 || rest.length + jokersLeft.length < runsLeft * 4) return false;
        const first = rest[0];
        const values = first[0] === 'A' ? [1, 14] : [rankOf(first)];
        for (const value of values) {
            for (let low = 1; low <= value; low++) {
                for (let len = Math.max(4, value - low + 1); len <= 13 && low + len - 1 <= 14; len++) {
                    const left = [...rest.slice(1)];
                    const got = [first];
                    for (let v = low; v < low + len; v++) {
                        if (v === value) continue;
                        const i = left.findIndex(c => c[1] === first[1] && (v === 14 ? c[0] === 'A' : rankOf(c) === v));
                        if (i >= 0) got.push(...left.splice(i, 1));
                    }
                    const need = len - got.length;
                    if (need > jokersLeft.length || need > got.length) continue;
                    const cards = [...got, ...jokersLeft.slice(0, need)];
                    const meld = runShapes(cards).find(shape => !chosen.some(m => contiguous(m, shape)));
                    if (!meld) continue;
                    chosen.push(meld);
                    if (walk(left, jokersLeft.slice(need), runsLeft - 1)) return true;
                    chosen.pop();
                }
            }
        }
        return false;
    };
    return walk(naturals, jokers, 3) ? chosen.map(m => m.cards) : null;
}

/**
 * 出せる組み方（最大 limit 通り）。include の札を全部使うものだけ
 * 残る手札の点が少ない順
 */
export function findContracts(hand, round, { include = [], limit = 4 } = {}) {
    if (round === 7) {
        const out = hand.length >= 12 && analyze(hand, 7).miss === 0 ? findOut(hand) : null;
        return out ? [out] : [];
    }
    const found = new Map();
    search(hand, CONTRACTS[round - 1], (miss, chosen) => {
        if (miss !== 0 || found.size > 200) return;
        const groups = assemble(hand, chosen);
        if (!groups) return;
        const used = groups.flat();
        if (include.some(c => !used.includes(c))) return;
        const key = groups.map(g => sortCards(g).map(c => c.slice(0, 2)).join('')).sort().join('|');
        if (!found.has(key)) found.set(key, { groups, jokers: used.filter(isJoker).length, left: hand.filter(c => !used.includes(c)) });
    });
    const weight = (entry) => entry.jokers * 100 + entry.left.reduce((s, c) => s + rankOf(c), 0) * -1;
    return [...found.values()].sort((a, b) => weight(a) - weight(b)).slice(0, limit).map(e => e.groups);
}
