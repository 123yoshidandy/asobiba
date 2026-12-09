/**
 * トランプの札と、ポーカーの役の判定・勝つ確率の見積もり（DOM に依存しない）
 *
 * 札は「ランク＋スート」の2文字（例：'AS'・'TD'・'QH'）。T は10
 * 役の強さは1つの整数（score）で表し、大きいほど強い。上位の桁が役の種類、続く5桁（4ビットずつ）が比べる数字の順
 *   0 ハイカード・1 ワンペア・2 ツーペア・3 スリーカード・4 ストレート・5 フラッシュ・6 フルハウス・7 フォーカード・8 ストレートフラッシュ
 * evaluate は2〜7枚（手札＋場）を受け取り、その中のいちばん強い5枚（5枚に満たなければある分）の役を返す
 */

export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));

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

export const categoryOf = (score) => score >>> 20;
const rankAt = (score, i) => (score >>> (16 - 4 * i)) & 15;

// mask（ビット v が「ランク v がある」）の中の、いちばん高いストレートの上端（A は 14 でも 1 でも数える）。なければ 0
function straightTop(mask) {
    const m = mask & (1 << 14) ? mask | (1 << 1) : mask;
    for (let top = 14; top >= 5; top--) if (((m >> (top - 4)) & 31) === 31) return top;
    return 0;
}

// 高い順に、n 個までのランク（exclude は除く）
function highest(counts, n, exclude = []) {
    const out = [];
    for (let v = 14; v >= 2 && out.length < n; v--) if (counts[v] > 0 && !exclude.includes(v)) out.push(v);
    return out;
}

export function evaluate(cards) {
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
        const top = straightTop(flushMask);
        if (top) return pack(8, [top]);
    }
    let quad = 0;
    const trips = [];
    const pairs = [];
    for (let v = 14; v >= 2; v--) {
        if (counts[v] === 4) quad = v;
        else if (counts[v] === 3) trips.push(v);
        else if (counts[v] === 2) pairs.push(v);
    }
    if (quad) return pack(7, [quad, ...highest(counts, 1, [quad])]);
    if (trips.length > 0 && (pairs.length > 0 || trips.length > 1)) return pack(6, [trips[0], Math.max(pairs[0] ?? 0, trips[1] ?? 0)]);
    if (flushMask) {
        const ranks = [];
        for (let v = 14; v >= 2 && ranks.length < 5; v--) if (flushMask & (1 << v)) ranks.push(v);
        return pack(5, ranks);
    }
    const top = straightTop(all);
    if (top) return pack(4, [top]);
    if (trips.length > 0) return pack(3, [trips[0], ...highest(counts, 2, [trips[0]])]);
    if (pairs.length >= 2) return pack(2, [pairs[0], pairs[1], ...highest(counts, 1, [pairs[0], pairs[1]])]);
    if (pairs.length === 1) return pack(1, [pairs[0], ...highest(counts, 3, [pairs[0]])]);
    return pack(0, highest(counts, 5));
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
export function bestFive(cards) {
    if (cards.length <= 5) return [...cards];
    let best = null;
    let bestScore = -1;
    const pick = (start, chosen) => {
        if (chosen.length === 5) {
            const score = evaluate(chosen);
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
    const [a, b] = [...hole].sort((x, y) => rankValue(y) - rankValue(x));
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
export function startPercentile(a, b) {
    const score = chenScore(a, b);
    let below = 0;
    let equal = 0;
    for (const s of START_SCORES) {
        if (s < score) below++;
        else if (s === score) equal++;
    }
    return (below + equal / 2) / START_SCORES.length;
}

// ---- 勝つ確率の見積もり ----

/**
 * 手札と場から、これから場が開ききったとき、opponents 人の相手に勝つ確率（同点は山分け）を、乱数で試して見積もる
 * ranges：相手ごとの「最初の2枚の上位何割まで持っていそうか」（0〜1。null ならどんな手札も）。強い読みのための絞り込み
 * random は呼ぶ側が渡す（ゲームの乱数とは別。同じ入力なら同じ結果）
 */
export function estimateEquity({ hole, board, opponents, samples = 200, random, ranges = null }) {
    if (opponents <= 0) return 1;
    const known = new Set([...hole, ...board]);
    const pool = DECK.filter(card => !known.has(card));
    const need = 5 - board.length;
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
            let a;
            let b;
            for (let tries = 0; tries < 8; tries++) {
                // 候補の2枚を先頭に寄せて見る（合わなければ別の2枚を試す。最後は合わなくてもそのまま使う）
                a = draw(k);
                b = draw(k + 1);
                if (top === null || top === undefined || top >= 1 || startPercentile(a, b) >= 1 - top) break;
            }
            hands.push([a, b]);
            k += 2;
        }
        const extra = [];
        for (let i = 0; i < need; i++) extra.push(draw(k++));
        const full = board.concat(extra);
        const mine = evaluate(hole.concat(full));
        let beaten = true;
        let tied = 1;
        for (const hand of hands) {
            const theirs = evaluate(hand.concat(full));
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
