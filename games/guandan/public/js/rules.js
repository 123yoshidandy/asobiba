/**
 * 掼蛋の札と役の決まり（状態を持たない関数だけ）
 *
 * 札は「数字＋マーク＋組（0・1）」の3文字（例：'3S0'・'TH1'）。T は10。ジョーカーは小が 'x10'・'x11'、大が 'x20'・'x21'
 * 級（level）は 2〜14（11=J・12=Q・13=K・14=A）。級の数字の札は A より強く、ハートの級札はジョーカー以外の代わりになる（万能札）
 */

export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const SMALL = 'x1';
export const BIG = 'x2';
export const DECK = [0, 1].flatMap(copy => [
    ...SUITS.flatMap(suit => RANKS.map(rank => `${rank}${suit}${copy}`)),
    `${SMALL}${copy}`, `${BIG}${copy}`
]);

const SMALL_VALUE = 16;
const BIG_VALUE = 17;
export const LEVEL_VALUE = 15;

export const isJoker = (card) => card[0] === 'x';
export const faceOf = (card) => card.slice(0, 2);
export const suitOf = (card) => (isJoker(card) ? null : card[1]);
// 並びで数えるときの数字（2〜14。ジョーカーは 16・17）
export const numberOf = (card) => (card[0] === 'x' ? (card[1] === '1' ? SMALL_VALUE : BIG_VALUE) : RANKS.indexOf(card[0]) + 2);
export const rankName = (n) => (n === SMALL_VALUE ? '小ジョーカー' : n === BIG_VALUE ? '大ジョーカー' : n === 1 ? 'A' : n === 10 ? '10' : RANKS[n - 2]);
export const levelName = (level) => rankName(level);
export const isWild = (card, level) => card[1] === 'H' && numberOf(card) === level;
// 強さ（級の数字は A の上、ジョーカーの下）
export const valueOf = (card, level) => {
    const n = numberOf(card);
    return n === level ? LEVEL_VALUE : n;
};
// 数字 n の強さ
export const valueOfRank = (n, level) => (n === level ? LEVEL_VALUE : n);

const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 };
// 手札の並び：強い順。万能札は左端
export function sortCards(cards, level) {
    const weight = (card) => (isWild(card, level) ? 100 : valueOf(card, level));
    return [...cards].sort((a, b) => weight(b) - weight(a) || (SUIT_ORDER[a[1]] ?? 9) - (SUIT_ORDER[b[1]] ?? 9) || (a < b ? -1 : a > b ? 1 : 0));
}

// 役の種類。bomb の power は 4〜10 枚＝4〜10、同じマークの続き＝5.5、ジョーカー4枚＝100
export const KIND_NAMES = {
    single: '1枚', pair: 'ペア', triple: '3枚', full: '3枚＋ペア', straight: '順子', tube: '連続ペア', plate: '連続3枚',
    bomb: '爆弾', flush: '同じマークの続き', kings: 'ジョーカー4枚'
};
export const KINDS = Object.keys(KIND_NAMES);
export const FLUSH_POWER = 5.5;
export const KINGS_POWER = 100;

// 並びの決まり：長さ（数字の数）と、同じ数字を何枚ずつ使うか
export const RUNS = { straight: { span: 5, each: 1 }, tube: { span: 3, each: 2 }, plate: { span: 2, each: 3 } };

export const isBomb = (play) => play.power > 0;

const reading = (kind, key, size, power = 0) => ({ kind, key, size, power });

// cards の、考えられる読み方をすべて返す（万能札は、何にでも読み替える）
export function readings(cards, level) {
    const size = cards.length;
    const found = [];
    if (size === 0 || size > 10) return found;
    const fixed = cards.filter(c => !isWild(c, level));
    const wild = size - fixed.length;
    const jokers = fixed.filter(isJoker);
    const counts = new Map();
    fixed.forEach(c => counts.set(numberOf(c), (counts.get(numberOf(c)) ?? 0) + 1));
    const numbers = [...counts.keys()];

    if (size === 1) {
        found.push(reading('single', valueOf(cards[0], level), 1));
        return found;
    }
    // 同じ数字だけ
    if (numbers.length <= 1) {
        const n = numbers[0] ?? level;
        const joker = jokers.length > 0;
        const value = joker ? n : valueOfRank(n, level);
        if (size === 2 && (!joker || wild === 0)) found.push(reading('pair', value, 2));
        if (size === 3 && !joker) found.push(reading('triple', value, 3));
        if (size >= 4 && !joker) found.push(reading('bomb', value, size, size));
    }
    if (size === 4 && jokers.length === 4) found.push(reading('kings', BIG_VALUE, 4, KINGS_POWER));
    if (size === 5) found.push(...fullReadings(counts, wild, level));
    for (const [kind, { span, each }] of Object.entries(RUNS)) {
        if (size !== span * each || jokers.length > 0) continue;
        for (let start = 1; start + span - 1 <= 14; start++) {
            if (!fitsRun(counts, start, span, each)) continue;
            if (kind !== 'straight') {
                found.push(reading(kind, start, size));
                continue;
            }
            const oneSuit = new Set(fixed.map(suitOf)).size <= 1;
            if (oneSuit) found.push(reading('flush', start, size, FLUSH_POWER));
            // 万能札がなく同じマークだけのときは、順子ではなく爆弾になる
            if (!oneSuit || wild > 0) found.push(reading('straight', start, size));
        }
    }
    return found;
}

// start から span 個の数字に、each 枚までずつで収まるか（足りない分は万能札）
function fitsRun(counts, start, span, each) {
    let used = 0;
    for (let i = 0; i < span; i++) {
        const n = start + i === 1 ? 14 : start + i;
        const have = counts.get(n) ?? 0;
        if (have > each) return false;
        used += have;
    }
    let total = 0;
    counts.forEach(v => { total += v; });
    return used === total;
}

function fullReadings(counts, wild, level) {
    const out = [];
    for (let t = 2; t <= 14; t++) {
        const triple = counts.get(t) ?? 0;
        if (triple > 3) continue;
        for (const p of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, SMALL_VALUE, BIG_VALUE]) {
            if (p === t) continue;
            const pair = counts.get(p) ?? 0;
            if (pair > 2 || (p >= SMALL_VALUE && pair !== 2)) continue;
            let total = 0;
            counts.forEach(v => { total += v; });
            if (total !== triple + pair || (3 - triple) + (2 - pair) !== wild) continue;
            out.push(reading('full', valueOfRank(t, level), 5));
        }
    }
    return out;
}

export function beats(play, field) {
    if (!field) return true;
    if (play.power > 0) return play.power > field.power || (play.power === field.power && play.key > field.key);
    return field.power === 0 && play.kind === field.kind && play.key > field.key;
}

const stronger = (a, b) => b.power - a.power || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || b.key - a.key;

// 場に出せる読み方のうち、いちばん強いもの。出せないときは理由を返す
export function readPlay(cards, field, level) {
    const all = readings(cards, level);
    if (all.length === 0) return { play: null, why: 'その組み合わせでは出せません' };
    const ok = all.filter(p => beats(p, field)).sort(stronger);
    if (ok.length === 0) {
        const same = field && all.some(p => p.kind === field.kind);
        return { play: null, why: same ? '場より弱いので出せません' : `場は${KIND_NAMES[field.kind]}です。同じ形か爆弾を出します` };
    }
    return { play: ok[0], why: null };
}

export function playText(play, level) {
    if (!play) return '';
    const name = KIND_NAMES[play.kind];
    if (play.kind === 'kings') return name;
    const rank = play.kind === 'straight' || play.kind === 'flush' || play.kind === 'tube' || play.kind === 'plate'
        ? `${rankName(play.key)}から`
        : rankName(play.key === LEVEL_VALUE ? level : play.key);
    return play.kind === 'bomb' ? `${play.size}枚の爆弾（${rank}）` : `${name}（${rank}）`;
}

/**
 * 手札から作れる出し方を並べる（同じ強さのマーク違いは1つだけ）
 * 返すのは { cards, kind, key, size, power }。field があれば、それに勝てるものだけ
 */
export function legalPlays(hand, field, level) {
    const wild = hand.filter(c => isWild(c, level));
    const byNumber = new Map();
    for (const card of hand) {
        if (isWild(card, level)) continue;
        const n = numberOf(card);
        if (!byNumber.has(n)) byNumber.set(n, []);
        byNumber.get(n).push(card);
    }
    const cardsOf = (n) => byNumber.get(n) ?? [];
    const out = [];
    const add = (cards, kind, key, power = 0) => {
        const play = { kind, key, size: cards.length, power };
        if (beats(play, field)) out.push({ cards, ...play });
    };
    // 数字 n を k 枚（足りない分は万能札）。作れなければ null
    const take = (n, k, wildLeft = wild.length) => {
        const have = cardsOf(n);
        const need = Math.max(0, k - have.length);
        if (have.length === 0 || need > wildLeft) return null;
        return [...have.slice(0, k), ...wild.slice(wild.length - wildLeft, wild.length - wildLeft + need)];
    };

    // 1枚
    for (const n of byNumber.keys()) add([cardsOf(n)[0]], 'single', n >= SMALL_VALUE ? n : valueOfRank(n, level));
    if (wild.length > 0 && !byNumber.has(level)) add([wild[0]], 'single', LEVEL_VALUE);
    // ペア・3枚・爆弾
    for (const n of byNumber.keys()) {
        if (n >= SMALL_VALUE) {
            if (cardsOf(n).length === 2) add([...cardsOf(n)], 'pair', n);
            continue;
        }
        const value = valueOfRank(n, level);
        for (let k = 2; k <= 10; k++) {
            const cards = take(n, k);
            if (!cards) continue;
            if (k === 2) add(cards, 'pair', value);
            else if (k === 3) add(cards, 'triple', value);
            else add(cards, 'bomb', value, k);
        }
    }
    if (wild.length === 2 && !byNumber.has(level)) add([...wild], 'pair', LEVEL_VALUE);
    if (cardsOf(SMALL_VALUE).length === 2 && cardsOf(BIG_VALUE).length === 2) add([...cardsOf(SMALL_VALUE), ...cardsOf(BIG_VALUE)], 'kings', BIG_VALUE, KINGS_POWER);
    // 3枚＋ペア
    for (let t = 2; t <= 14; t++) {
        const triple = take(t, 3);
        if (!triple) continue;
        const wildLeft = wild.length - triple.filter(c => isWild(c, level)).length;
        for (const p of byNumber.keys()) {
            if (p === t) continue;
            const pair = p >= SMALL_VALUE ? (cardsOf(p).length === 2 ? [...cardsOf(p)] : null) : take(p, 2, wildLeft);
            if (pair) add([...triple, ...pair], 'full', valueOfRank(t, level));
        }
    }
    // 並び
    for (const [kind, { span, each }] of Object.entries(RUNS)) {
        for (let start = 1; start + span - 1 <= 14; start++) {
            const numbers = Array.from({ length: span }, (_, i) => (start + i === 1 ? 14 : start + i));
            const cards = [];
            let used = 0;
            for (const n of numbers) {
                const have = cardsOf(n).slice(0, each);
                used += each - have.length;
                cards.push(...have);
            }
            if (used > wild.length) continue;
            const full = [...cards, ...wild.slice(0, used)];
            if (kind !== 'straight') {
                add(full, kind, start);
                continue;
            }
            // 順子は、マークがそろわない組み合わせを1つ
            const mixed = mixedSuits(numbers.map(n => cardsOf(n)), wild, used);
            if (mixed) add(mixed, 'straight', start);
            // 同じマークの続きは、マークごとに
            for (const suit of SUITS) {
                const own = numbers.map(n => cardsOf(n).find(c => suitOf(c) === suit)).filter(Boolean);
                if (span - own.length <= wild.length) add([...own, ...wild.slice(0, span - own.length)], 'flush', start, FLUSH_POWER);
            }
        }
    }
    return out;
}

function mixedSuits(groups, wild, used) {
    const picked = groups.map(g => g[0]).filter(Boolean);
    if (used > 0) return [...picked, ...wild.slice(0, used)];
    if (new Set(picked.map(suitOf)).size > 1) return picked;
    for (let i = 0; i < groups.length; i++) {
        const other = groups[i].find(c => suitOf(c) !== suitOf(picked[0]));
        if (other) return picked.map((c, j) => (j === i ? other : c));
    }
    return null;
}
