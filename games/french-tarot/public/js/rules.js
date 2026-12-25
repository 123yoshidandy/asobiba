/**
 * フレンチタロットの札と点の決まり（DOM に依存しない）
 *
 * 札は78枚。スートの札は「ランク＋スート」（'1S'〜'9S'・'TS'=10・'JS'=従者・'CS'=騎士・'QS'=女王・'KS'=王）、
 * 切り札は 'a01'〜'a21'、愚者は 'EX'。
 * 札の点は半分の単位（0.5点 = 1）で持つ。全部で 182（91点）。
 */

export const PLAYER_CHOICES = [4, 3];
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 4;
export const HAND_SIZES = { 3: 24, 4: 18 };
export const CHIEN_SIZE = 6;
export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = '123456789TJCQK';
export const EXCUSE = 'EX';
export const PETIT = 'a01';
export const BOUTS = ['a01', 'a21', EXCUSE];
export const TRUMPS = Array.from({ length: 21 }, (_, i) => `a${String(i + 1).padStart(2, '0')}`);
export const DECK = [...SUITS.flatMap(s => [...RANKS].map(r => r + s)), ...TRUMPS, EXCUSE];
export const SUIT_NAMES = { S: 'スペード', H: 'ハート', C: 'クラブ', D: 'ダイヤ' };
const SUIT_MARKS = { S: '♠', H: '♥', C: '♣', D: '♦' };
const RANK_NAMES = { T: '10', J: 'J', C: 'C', Q: 'Q', K: 'K' };

// 競りの宣言（低い順）
export const BIDS = ['petite', 'garde', 'sans', 'contre'];
export const BID_NAMES = { petite: 'プチ', garde: 'ガルド', sans: 'ガルド・サン', contre: 'ガルド・コントル' };
export const BID_MULTIPLIERS = { petite: 1, garde: 2, sans: 4, contre: 6 };

// 取るのに要る点（取った中の1・21・愚者の数ごと）
export const TARGETS = [56, 51, 41, 36];
export const BASE_POINTS = 25;
export const PETIT_BONUS = 10;
export const CHELEM = { announced: 400, failed: -200, silent: 200 };
export const POIGNEE_SIZES = { 3: [13, 15, 18], 4: [10, 13, 15] };
export const POIGNEE_POINTS = [20, 30, 40];

export const isTrump = (card) => card[0] === 'a';
export const trumpNumber = (card) => (isTrump(card) ? Number(card.slice(1)) : 0);
export const suitOf = (card) => (isTrump(card) ? 'a' : card === EXCUSE ? 'x' : card[1]);
export const rankIndex = (card) => (isTrump(card) ? trumpNumber(card) : card === EXCUSE ? 0 : RANKS.indexOf(card[0]) + 1);
export const isBout = (card) => BOUTS.includes(card);
export const isKing = (card) => card[0] === 'K';

export function cardValue(card) {
    if (isBout(card) || isKing(card)) return 9;
    if (isTrump(card)) return 1;
    return { Q: 7, C: 5, J: 3 }[card[0]] ?? 1;
}
export const handValue = (cards) => cards.reduce((sum, c) => sum + cardValue(c), 0);

export function cardText(card) {
    if (card === EXCUSE) return '愚者';
    if (isTrump(card)) return `切り札${trumpNumber(card)}`;
    return `${SUIT_MARKS[card[1]]}${RANK_NAMES[card[0]] ?? card[0]}`;
}

const ORDER = { S: 0, H: 1, C: 2, D: 3, a: 4, x: 5 };
export const sortCards = (cards) => [...cards].sort((a, b) => ORDER[suitOf(a)] - ORDER[suitOf(b)] || rankIndex(a) - rankIndex(b));

// 場に出たスート（愚者を除く最初の札）。まだなければ null
export function ledSuit(trick) {
    const first = trick.find(t => t.card !== EXCUSE);
    return first ? suitOf(first.card) : null;
}

export const highestTrump = (trick) => trick.reduce((max, t) => Math.max(max, trumpNumber(t.card)), 0);

// いま取っている札（切り札があれば一番強い切り札、なければ出されたスートの一番強い札）
export function winningPlay(trick) {
    const led = ledSuit(trick);
    const power = (t) => (isTrump(t.card) ? 100 + trumpNumber(t.card) : suitOf(t.card) === led ? rankIndex(t.card) : -1);
    return trick.reduce((best, t) => (power(t) > power(best) ? t : best), trick[0]);
}

// 出せる札。愚者はいつでも出せる。スートがなければ切り札、切り札は出ている切り札より強いものを出す
export function legalCards(hand, trick) {
    const led = ledSuit(trick);
    if (led === null) return [...hand];
    const excuse = hand.includes(EXCUSE) ? [EXCUSE] : [];
    if (led !== 'a') {
        const follow = hand.filter(c => suitOf(c) === led);
        if (follow.length > 0) return [...follow, ...excuse];
    }
    const trumps = hand.filter(isTrump);
    if (trumps.length === 0) return [...hand];
    const high = highestTrump(trick);
    const over = trumps.filter(c => trumpNumber(c) > high);
    return [...(over.length > 0 ? over : trumps), ...excuse];
}

// 捨てられる札（捨て札の決まり）。王と1・21・愚者は捨てられない。切り札は、ほかが6枚に足りないときだけ
export function discardable(hand) {
    const plain = hand.filter(c => !isTrump(c) && c !== EXCUSE && !isKing(c));
    if (plain.length >= CHIEN_SIZE) return { cards: plain, forced: [] };
    return { cards: [...plain, ...hand.filter(c => isTrump(c) && !isBout(c))], forced: plain };
}

export function validDiscard(hand, cards) {
    if (!Array.isArray(cards) || cards.length !== CHIEN_SIZE || new Set(cards).size !== CHIEN_SIZE) return false;
    const rule = discardable(hand);
    return cards.every(c => hand.includes(c) && rule.cards.includes(c)) && rule.forced.every(c => cards.includes(c));
}

// ポワニエの段階（0〜2）。足りなければ -1
export function poigneeLevel(hand, players) {
    const count = hand.filter(c => isTrump(c) || c === EXCUSE).length;
    return POIGNEE_SIZES[players].findLastIndex(size => count >= size);
}

// ポワニエで見せる札：弱い切り札から。愚者は、足りないときだけ
export function poigneeCards(hand, players) {
    const level = poigneeLevel(hand, players);
    if (level < 0) return null;
    const size = POIGNEE_SIZES[players][level];
    const trumps = sortCards(hand.filter(isTrump));
    return trumps.length >= size ? trumps.slice(0, size) : [...trumps, EXCUSE];
}

// 1の切り札だけを持つ（愚者もない）配りは、やり直し
export const isPetitSec = (hand) => hand.includes(PETIT) && !hand.includes(EXCUSE) && hand.filter(isTrump).length === 1;

/**
 * 1回の配りの点
 * taker 側の札の点（half）と、取った1・21・愚者の数から、宣言した人が相手1人ごとに受け取る点を出す
 */
export function handScore({ bid, half, bouts, petit = 0, poignee = 0, chelem = 0 }) {
    const diff = half - TARGETS[bouts] * 2;
    const made = diff >= 0;
    const sign = made ? 1 : -1;
    const points = Math.ceil(Math.abs(diff) / 2);
    const score = (sign * (BASE_POINTS + points) + petit * PETIT_BONUS) * BID_MULTIPLIERS[bid] + sign * poignee + chelem;
    return { made, points, score };
}

/**
 * 宣言した側が取ったトリックの点（半分の単位）と、1・21・愚者の数
 * tricks: [{ plays: [{ seat, card }], winner }]、extra: 宣言した側の点になる伏せ札・場の札
 */
export function tallyTricks(tricks, taker, extra) {
    let half = 0;
    let bouts = 0;
    const give = (card) => {
        half += cardValue(card);
        if (isBout(card)) bouts++;
    };
    tricks.forEach((trick, i) => {
        const attack = trick.winner === taker;
        for (const { seat, card } of trick.plays) {
            if (card !== EXCUSE || trick.winner === seat) {
                if (attack) give(card);
                continue;
            }
            // 愚者は出した側に残り、代わりに0.5点の札を渡す。最後のトリックでは、相手の側に移る
            const owner = seat === taker;
            if (i === tricks.length - 1) {
                if (!owner) give(card);
            } else {
                if (owner) give(card);
                if (owner !== attack) half += attack ? 1 : -1;
            }
        }
    });
    extra.forEach(give);
    return { half, bouts };
}

// 最後のトリック（愚者で締めて取ったときは、その前）に切り札の1があれば、宣言した側が取れば 1、相手なら -1
export function petitAtEnd(tricks, taker) {
    let index = tricks.length - 1;
    const last = tricks[index];
    if (index > 0 && last.plays[0].card === EXCUSE && last.winner === last.plays[0].seat) index--;
    const trick = tricks[index];
    if (!trick.plays.some(p => p.card === PETIT)) return 0;
    return trick.winner === taker ? 1 : -1;
}
