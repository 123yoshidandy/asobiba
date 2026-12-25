/**
 * ファイブハンドレッドの札と宣言の決まり（状態を持たない。ゲーム・CPU・画面で共通）
 *
 * カードは「ランク＋スート」の2文字（例：'4H'・'TD'・'JS'・'AH'）と、ジョーカー 'JK'。T は10
 * 43枚：赤（D・H）は 4〜A、黒（S・C）は 5〜A、それにジョーカー1枚
 * スートの強さの順（宣言）は S < C < D < H < N（ノートランプ）
 */

export const PLAYERS = 4;
export const HAND_SIZE = 10;
export const KITTY_SIZE = 3;
export const JOKER = 'JK';
export const SUITS = ['S', 'C', 'D', 'H'];
export const STRAINS = ['S', 'C', 'D', 'H', 'N'];
export const LEVEL_CHOICES = [6, 7, 8, 9, 10];
export const RANKS = ['4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const SAME_COLOR = { C: 'S', S: 'C', D: 'H', H: 'D' };
export const SUIT_NAMES = { S: 'スペード', C: 'クラブ', D: 'ダイヤ', H: 'ハート', N: 'ノートランプ' };
export const SUIT_MARKS = { S: '♠', C: '♣', D: '♦', H: '♥', N: 'NT' };
export const MISERE_POINTS = 250;
export const OPEN_POINTS = 500;
export const SLAM_POINTS = 250;
export const TARGET = 500;

export const DECK = [...SUITS.flatMap(s => RANKS.filter(r => r !== '4' || s === 'D' || s === 'H').map(r => r + s)), JOKER];

export const teamOf = (seat) => seat % 2;
export const partnerOf = (seat) => (seat + 2) % PLAYERS;
export const suitOf = (card) => (card === JOKER ? null : card[1]);
export const rankIndex = (card) => RANKS.indexOf(card[0]);
export const cardText = (card) => (card === JOKER ? 'ジョーカー' : `${SUIT_MARKS[card[1]]}${card[0] === 'T' ? '10' : card[0]}`);

// 切り札のある数の宣言の点（Avondale の表）
export const trickValue = (tricks, suit) => 40 + 100 * (tricks - 6) + 20 * STRAINS.indexOf(suit);

// 宣言：{ kind: 'tricks', tricks, suit } | { kind: 'misere' } | { kind: 'open' }
export function bidValue(bid) {
    if (bid.kind === 'misere') return MISERE_POINTS;
    if (bid.kind === 'open') return OPEN_POINTS;
    return trickValue(bid.tricks, bid.suit);
}

// 宣言の強さの順。ミゼールは7の上・8の下、オープンミゼールは10ダイヤの上・10ハートの下
export const bidRank = (bid) => ({ misere: 230, open: 490 })[bid.kind] ?? bidValue(bid);

export const bidText = (bid) => (bid.kind === 'misere' ? 'ミゼール' : bid.kind === 'open' ? 'オープンミゼール' : `${bid.tricks}${SUIT_MARKS[bid.suit]}`);

export const isMisere = (bid) => !!bid && bid.kind !== 'tricks';

// いまの最高の宣言 high に対して、bid を言えるか（ミゼールは、7の宣言が最高のときだけ）
export function canBid(bid, high) {
    if (bid.kind === 'misere' && !(high?.kind === 'tricks' && high.tricks === 7)) return false;
    return !high || bidRank(bid) > bidRank(high);
}

/*
 * 出すときの決まり。ctx: { trump: 'S'|'C'|'D'|'H'|null, jokerSuit: 'S'…|null, misere: boolean, ledSuits: 出し始めたスートの配列 }
 * 切り札がない（ノートランプ・ミゼール）とき、指定されていないジョーカーはどのスートでもない（'X'）
 */
export function effSuit(card, ctx) {
    if (card === JOKER) return ctx.trump ?? ctx.jokerSuit ?? 'X';
    if (ctx.trump && card[0] === 'J' && card[1] === SAME_COLOR[ctx.trump]) return ctx.trump;
    return card[1];
}

// 札の強さ。led：最初のスート（切り札でも最初のスートでもない札は 0 = 勝てない）
export function cardPower(card, ctx, led) {
    if (card === JOKER) {
        if (ctx.trump || !ctx.jokerSuit) return 200;
        return led === ctx.jokerSuit ? 50 : 0;
    }
    const suit = effSuit(card, ctx);
    if (suit === ctx.trump) {
        if (card[0] === 'J') return card[1] === ctx.trump ? 120 : 119;
        return 100 + rankIndex(card);
    }
    return suit === led ? 10 + rankIndex(card) : 0;
}

// trick: [{ seat, card, led? }]。最初の札の led が最初のスート
export const ledSuit = (trick, ctx) => trick[0].led ?? effSuit(trick[0].card, ctx);

export function winningPlay(trick, ctx) {
    const led = ledSuit(trick, ctx);
    return trick.reduce((best, t) => (cardPower(t.card, ctx, led) > cardPower(best.card, ctx, led) ? t : best));
}

// 指定されていないジョーカーを、ノートランプ・ミゼールで最初に出すときに指定できるスート
export const jokerLeadSuits = (ctx) => SUITS.filter(s => !ctx.ledSuits.includes(s));

const looseJoker = (ctx) => !ctx.trump && !ctx.jokerSuit;

// 出せる札
export function legalCards(hand, trick, ctx) {
    if (trick.length === 0) {
        // 4つのスートがすべて出たあとは、指定のないジョーカーは最後の1枚でしか出せない
        if (looseJoker(ctx) && hand.length > 1 && jokerLeadSuits(ctx).length === 0) return hand.filter(c => c !== JOKER);
        return [...hand];
    }
    const led = ledSuit(trick, ctx);
    const follow = hand.filter(c => effSuit(c, ctx) === led);
    if (follow.length > 0) return follow;
    // ミゼールでは、出されたスートがなければジョーカーを出さなければならない
    if (ctx.misere && looseJoker(ctx) && hand.includes(JOKER)) return [JOKER];
    return [...hand];
}

// 手札の並び：スートごとに強い順。切り札を左に
export function sortCards(cards, ctx = { trump: null, jokerSuit: null }) {
    const order = ['X', ...(ctx.trump ? [ctx.trump] : []), ...['S', 'H', 'C', 'D'].filter(s => s !== ctx.trump)];
    const group = (card) => order.indexOf(card === JOKER ? (ctx.trump ?? ctx.jokerSuit ?? 'X') : effSuit(card, ctx));
    const power = (card) => cardPower(card, ctx, card === JOKER ? ctx.jokerSuit : effSuit(card, ctx));
    return [...cards].sort((a, b) => group(a) - group(b) || power(b) - power(a));
}

/*
 * 1回の配りの点。contract: { seat, kind, tricks, suit }、taken: 席ごとの取ったトリック
 * 戻り値: { made, delta: [組0の点, 組1の点], slam }
 */
export function handScore(contract, taken) {
    const team = teamOf(contract.seat);
    const value = bidValue(contract);
    const ours = taken[team] + taken[team + 2];
    const delta = [0, 0];
    if (isMisere(contract)) {
        const made = ours === 0;
        delta[team] = made ? value : -value;
        return { made, delta, slam: false };
    }
    const made = ours >= contract.tricks;
    const slam = made && ours === HAND_SIZE && value < SLAM_POINTS;
    delta[team] = made ? (slam ? SLAM_POINTS : value) : -value;
    delta[1 - team] = (HAND_SIZE - ours) * 10;
    return { made, delta, slam };
}
