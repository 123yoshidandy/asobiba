/**
 * トランプの札と、ポーカーの役の判定・勝つ確率の見積もり（DOM に依存しない）
 *
 * 札は「ランク＋スート」の2文字（例：'AS'・'TD'・'QH'）。T は10
 * 役の強さは1つの整数（score）で表し、大きいほど強い。上位の桁が役の種類、続く5桁（4ビットずつ）が比べる数字の順
 *   0 ハイカード・1 ワンペア・2 ツーペア・3 スリーカード・4 ストレート・5 フラッシュ・6 フルハウス・7 フォーカード・8 ストレートフラッシュ
 * evaluate は2〜7枚（手札＋場）を受け取り、その中のいちばん強い5枚（5枚に満たなければある分）の役を返す
 *
 * 変わった遊び方（rules = { omaha, short }。どちらも別々に選べる）
 * - pineapple：手札3枚を配り、フロップを見てから1枚捨てる（捨てたあとの役の作り方は、ふつうと同じ）
 * - omaha：手札4枚。手札からちょうど2枚と、場からちょうど3枚で役を作る（evaluateHand・bestHandCards）
 * - short：2〜5を除いた36枚。フラッシュがフルハウスより強く、A-6-7-8-9 もストレート
 *   短い山札の score には印（SHORT_FLAG）を付け、役の桁はフラッシュとフルハウスを入れ替えて持つ（大小の比較はそのまま使える）
 */

import { createRandom } from './random.js';

export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const SHORT_DECK = DECK.filter(card => !'2345'.includes(card[0]));
export const deckFor = (rules) => (rules?.short ? SHORT_DECK : DECK);

const RANK_VALUE = Object.fromEntries(RANKS.map((r, i) => [r, i + 2]));
const SUIT_INDEX = { S: 0, H: 1, D: 2, C: 3 };

export const rankValue = (card) => RANK_VALUE[card[0]];
export const suitOf = (card) => card[1];
// 数字の表示（10 は T と書かない）
export const rankText = (value) => (value === 14 ? 'A' : value === 13 ? 'K' : value === 12 ? 'Q' : value === 11 ? 'J' : String(value));

export const CATEGORY_NAMES = ['ハイカード', 'ワンペア', 'ツーペア', 'スリーカード', 'ストレート', 'フラッシュ', 'フルハウス', 'フォーカード', 'ストレートフラッシュ'];

const pack = (category, ranks) => {
    let score = category;
    for (let i = 0; i < 5; i++) score = score * 16 + (ranks[i] ?? 0);
    return score;
};

const SHORT_FLAG = 1 << 24;
const swapped = (category) => (category === 5 ? 6 : category === 6 ? 5 : category);
// 役の種類（短い山札で入れ替えた桁は、元の番号に戻す）
export const categoryOf = (score) => (score >= SHORT_FLAG ? swapped((score >>> 20) & 15) : score >>> 20);
const rankAt = (score, i) => (score >>> (16 - 4 * i)) & 15;

// mask（ビット v が「ランク v がある」）の中の、いちばん高いストレートの上端（A は 14 でも 1 でも数える）。なければ 0
function straightTop(mask, short) {
    // 短い山札の A は、5 の代わりに 6 の下にも付く（A-6-7-8-9 は9ハイ）
    const m = mask & (1 << 14) ? mask | (1 << (short ? 5 : 1)) : mask;
    for (let top = 14; top >= 5; top--) if (((m >> (top - 4)) & 31) === 31) return top;
    return 0;
}

// 高い順に、n 個までのランク（exclude は除く）
function highest(counts, n, exclude = []) {
    const out = [];
    for (let v = 14; v >= 2 && out.length < n; v--) if (counts[v] > 0 && !exclude.includes(v)) out.push(v);
    return out;
}

export function evaluate(cards, rules = null) {
    const short = !!rules?.short;
    const score = (category, ranks) => (short ? SHORT_FLAG + pack(swapped(category), ranks) : pack(category, ranks));
    const counts = new Array(15).fill(0);
    const masks = [0, 0, 0, 0];
    const suitCounts = [0, 0, 0, 0];
    let all = 0;
    for (const card of cards) {
        const v = RANK_VALUE[card[0]];
        const s = SUIT_INDEX[card[1]];
        counts[v]++;
        masks[s] |= 1 << v;
        suitCounts[s]++;
        all |= 1 << v;
    }
    let flushMask = 0;
    for (let s = 0; s < 4; s++) if (suitCounts[s] >= 5) flushMask = masks[s];
    if (flushMask) {
        const top = straightTop(flushMask, short);
        if (top) return score(8, [top]);
    }
    let quad = 0;
    const trips = [];
    const pairs = [];
    for (let v = 14; v >= 2; v--) {
        if (counts[v] === 4) quad = v;
        else if (counts[v] === 3) trips.push(v);
        else if (counts[v] === 2) pairs.push(v);
    }
    if (quad) return score(7, [quad, ...highest(counts, 1, [quad])]);
    // 7枚では、フラッシュとフルハウスは同時にできないので、調べる順は短い山札でも同じでよい
    if (trips.length > 0 && (pairs.length > 0 || trips.length > 1)) return score(6, [trips[0], Math.max(pairs[0] ?? 0, trips[1] ?? 0)]);
    if (flushMask) {
        const ranks = [];
        for (let v = 14; v >= 2 && ranks.length < 5; v--) if (flushMask & (1 << v)) ranks.push(v);
        return score(5, ranks);
    }
    const top = straightTop(all, short);
    if (top) return score(4, [top]);
    if (trips.length > 0) return score(3, [trips[0], ...highest(counts, 2, [trips[0]])]);
    if (pairs.length >= 2) return score(2, [pairs[0], pairs[1], ...highest(counts, 1, [pairs[0], pairs[1]])]);
    if (pairs.length === 1) return score(1, [pairs[0], ...highest(counts, 3, [pairs[0]])]);
    return score(0, highest(counts, 5));
}

// cards から n 枚を選ぶ組（足りなければ、ある分の1組）
function combos(cards, n) {
    if (cards.length <= n) return [cards];
    const out = [];
    const pick = (start, chosen) => {
        if (chosen.length === n) return void out.push([...chosen]);
        for (let i = start; i <= cards.length - (n - chosen.length); i++) {
            chosen.push(cards[i]);
            pick(i + 1, chosen);
            chosen.pop();
        }
    };
    pick(0, []);
    return out;
}

// 手札4枚の役：手札の2枚の組（pairs）と、場の3枚の組（triples）の中で、いちばん強いもの
function bestOmaha(pairs, triples, rules) {
    let best = -1;
    let cards = null;
    for (const pair of pairs) {
        for (const triple of triples) {
            const five = pair.concat(triple);
            const score = evaluate(five, rules);
            if (score > best) {
                best = score;
                cards = five;
            }
        }
    }
    return { score: best, cards };
}

const isOmaha = (hole, rules) => !!rules?.omaha && hole.length > 2;

// 手札と場の役の強さ。rules に合わせて、使える札の組み方を変える
export function evaluateHand(hole, board, rules = null) {
    if (!isOmaha(hole, rules)) return evaluate([...hole, ...board], rules);
    return bestOmaha(combos(hole, 2), combos(board, 3), rules).score;
}

// 役に使う5枚
export function bestHandCards(hole, board, rules = null) {
    if (!isOmaha(hole, rules)) return bestFive([...hole, ...board], rules);
    return bestOmaha(combos(hole, 2), combos(board, 3), rules).cards;
}

// 役の名前（かっこの中に、決め手の数字）
export function describeHand(score) {
    const category = categoryOf(score);
    const r0 = rankText(rankAt(score, 0));
    const r1 = rankText(rankAt(score, 1));
    switch (category) {
    case 0: return `ハイカード（${r0}）`;
    case 1: return `ワンペア（${r0}）`;
    case 2: return `ツーペア（${r0}と${r1}）`;
    case 3: return `スリーカード（${r0}）`;
    case 4: return `ストレート（${r0}ハイ）`;
    case 5: return `フラッシュ（${r0}ハイ）`;
    case 6: return `フルハウス（${r0}と${r1}）`;
    case 7: return `フォーカード（${r0}）`;
    default: return rankAt(score, 0) === 14 ? 'ロイヤルフラッシュ' : `ストレートフラッシュ（${r0}ハイ）`;
    }
}

export const categoryName = (score) => (categoryOf(score) === 8 && rankAt(score, 0) === 14 ? 'ロイヤルフラッシュ' : CATEGORY_NAMES[categoryOf(score)]);

// 6〜7枚から、いちばん強い5枚を選ぶ（画面で役に使った札を目立たせるため）。5枚以下はそのまま
export function bestFive(cards, rules = null) {
    if (cards.length <= 5) return [...cards];
    let best = null;
    let bestScore = -1;
    const pick = (start, chosen) => {
        if (chosen.length === 5) {
            const score = evaluate(chosen, rules);
            if (score > bestScore) {
                bestScore = score;
                best = [...chosen];
            }
            return;
        }
        for (let i = start; i < cards.length; i++) {
            if (cards.length - i < 5 - chosen.length) break;
            chosen.push(cards[i]);
            pick(i + 1, chosen);
            chosen.pop();
        }
    };
    pick(0, []);
    return best;
}

// 最初の2枚の呼び方（例：「A・K（同じスート）」「7のペア（ポケットペア）」）
export function holeText(hole) {
    const sorted = [...hole].sort((x, y) => rankValue(y) - rankValue(x));
    if (sorted.length > 2) return sorted.map(card => rankText(rankValue(card))).join('・');
    const [a, b] = sorted;
    if (rankValue(a) === rankValue(b)) return `${rankText(rankValue(a))}のペア（ポケットペア）`;
    return `${rankText(rankValue(a))}・${rankText(rankValue(b))}（${suitOf(a) === suitOf(b) ? '同じスート' : 'スート違い'}）`;
}

// ---- 最初の2枚の強さ（チェンの式を、0〜1 の順位にしたもの） ----

function chenScore(a, b) {
    const hi = Math.max(rankValue(a), rankValue(b));
    const lo = Math.min(rankValue(a), rankValue(b));
    const points = (v) => (v === 14 ? 10 : v === 13 ? 8 : v === 12 ? 7 : v === 11 ? 6 : v / 2);
    let score = points(hi);
    if (hi === lo) return Math.max(5, score * 2);
    if (suitOf(a) === suitOf(b)) score += 2;
    const gap = hi - lo - 1;
    score -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
    if (gap <= 1 && hi < 12) score += 1;
    return score;
}

// 全1326通りの最初の2枚の点数を並べた表（小さい順）
const START_SCORES = (() => {
    const list = [];
    for (let i = 0; i < DECK.length; i++) for (let j = i + 1; j < DECK.length; j++) list.push(chenScore(DECK[i], DECK[j]));
    return list.sort((x, y) => x - y);
})();

// 最初の2枚が、全部の組み合わせのうちどのくらい強いか（0＝最弱・1＝最強に近い）。同点は半分ずつ数える
const PERCENTILES = new Map();
export function startPercentile(a, b) {
    const score = chenScore(a, b);
    if (!PERCENTILES.has(score)) {
        let below = 0;
        let equal = 0;
        for (const s of START_SCORES) {
            if (s < score) below++;
            else if (s === score) equal++;
        }
        PERCENTILES.set(score, (below + equal / 2) / START_SCORES.length);
    }
    return PERCENTILES.get(score);
}

// 手札4枚の点：6通りの2枚組のうち、強い3組の平均
const fourScore = (hole) => combos(hole, 2).map(([a, b]) => startPercentile(a, b)).sort((x, y) => y - x).slice(0, 3).reduce((s, v) => s + v, 0) / 3;

// 手札4枚の順位は、決まったシードで引いた2000通りの中で数える（最初に使うときに1回だけ作る）
let fourTable = null;
function fourPercentile(hole) {
    if (!fourTable) {
        const random = createRandom(4);
        const deck = [...DECK];
        fourTable = Array.from({ length: 2000 }, () => {
            for (let i = 0; i < 4; i++) {
                const j = i + Math.floor(random() * (deck.length - i));
                [deck[i], deck[j]] = [deck[j], deck[i]];
            }
            return fourScore(deck.slice(0, 4));
        }).sort((x, y) => x - y);
    }
    const score = fourScore(hole);
    let lo = 0;
    let hi = fourTable.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (fourTable[mid] < score) lo = mid + 1;
        else hi = mid;
    }
    return lo / fourTable.length;
}

// 配られた手札（2枚か4枚）の強さの順位（0〜1）
export const holePercentile = (hole) => {
    if (hole.length > 3) return fourPercentile(hole);
    // 3枚（1枚捨てる前）は、いちばん良い2枚の組
    if (hole.length === 3) return Math.max(...combos(hole, 2).map(([a, b]) => startPercentile(a, b)));
    return startPercentile(hole[0], hole[1]);
};

// 3枚から、フロップを見て残す2枚（役のいちばん強い組。同じなら配られた順で先の組）
export function keepPair(hole, flop, rules = null) {
    let best = null;
    let bestScore = -1;
    for (const pair of combos(hole, 2)) {
        const score = evaluate([...pair, ...flop], rules);
        if (score > bestScore) {
            best = pair;
            bestScore = score;
        }
    }
    return best;
}

// ---- 勝つ確率の見積もり ----

/**
 * 手札と場から、これから場が開ききったとき、opponents 人の相手に勝つ確率（同点は山分け）を、乱数で試して見積もる
 * ranges：相手ごとの「最初の2枚の上位何割まで持っていそうか」（0〜1。null ならどんな手札も）。強い読みのための絞り込み
 * random は呼ぶ側が渡す（ゲームの乱数とは別。同じ入力なら同じ結果）
 */
export function estimateEquity({ hole, board, opponents, samples = 200, random, ranges = null, rules = null }) {
    if (opponents <= 0) return 1;
    const known = new Set([...hole, ...board]);
    const pool = deckFor(rules).filter(card => !known.has(card));
    const omaha = isOmaha(hole, rules);
    const myPairs = omaha ? combos(hole, 2) : null;
    const need = 5 - board.length;
    // パイナップル：相手は3枚持って、フロップを見て1枚捨てる（自分も3枚なら同じように選ぶ）
    const pineapple = !!rules?.pineapple;
    const dealt = pineapple ? 3 : hole.length;
    let total = 0;
    const draw = (from) => {
        const j = from + Math.floor(random() * (pool.length - from));
        [pool[from], pool[j]] = [pool[j], pool[from]];
        return pool[from];
    };
    for (let s = 0; s < samples; s++) {
        let k = 0;
        const hands = [];
        for (let o = 0; o < opponents; o++) {
            const top = ranges?.[o];
            let cards;
            for (let tries = 0; tries < 8; tries++) {
                // 候補の手札を先頭に寄せて見る（合わなければ別の札を試す。最後は合わなくてもそのまま使う）
                cards = Array.from({ length: dealt }, (_, i) => draw(k + i));
                if (top === null || top === undefined || top >= 1 || holePercentile(cards) >= 1 - top) break;
            }
            hands.push(cards);
            k += cards.length;
        }
        const extra = [];
        for (let i = 0; i < need; i++) extra.push(draw(k++));
        const full = board.concat(extra);
        const triples = omaha ? combos(full, 3) : null;
        const flop = full.slice(0, 3);
        const scoreOf = (cards, pairs) => (omaha ? bestOmaha(pairs, triples, rules).score : evaluate((cards.length === 3 && pineapple ? keepPair(cards, flop, rules) : cards).concat(full), rules));
        const mine = scoreOf(hole, myPairs);
        let beaten = true;
        let tied = 1;
        for (const hand of hands) {
            const theirs = scoreOf(hand, omaha ? combos(hand, 2) : null);
            if (theirs > mine) {
                beaten = false;
                break;
            }
            if (theirs === mine) tied++;
        }
        if (beaten) total += 1 / tied;
    }
    return total / samples;
}
