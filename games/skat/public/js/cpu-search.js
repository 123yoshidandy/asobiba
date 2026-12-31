/**
 * CPU の読み（DOM に依存しない）
 * - カードを0〜31の整数にした軽い対局の模擬（State）と、模擬の中で全員が使う決まった打ち方（pickCard）
 * - 見えない札（相手の手札・スカート）を、見えている情報と矛盾しないように配り直して（determinize）、最後まで模擬する
 * - 読みの打ち切りは、時間ではなく「模擬した手の数」（budget）で決める。乱数は呼び出し側が渡す決定的なもの
 */

import { SUITS, RANKS, DECK, GAME_TYPES, PLAYERS, HAND_SIZE, isTrump, strength, pointsOf, spitzen, scoreDeal, sortHand } from './game.js';

export const IDX = Object.fromEntries(DECK.map((c, i) => [c, i]));
export const toIdx = (cards) => cards.map(c => IDX[c]);
export const toCards = (idxs) => idxs.map(i => DECK[i]);

const PTS = DECK.map(pointsOf);
const TRUMP = 4;       // 効くスートの番号。0〜3 はスート、4 は切り札

// ゲームごとの表：eff（スート。切り札は4）・str（強さ）・top（スートごとに、強い順の札）
const TABLES = {};
for (const g of GAME_TYPES) {
    const eff = DECK.map(c => (isTrump(c, g) ? TRUMP : SUITS.indexOf(c[1])));
    const str = DECK.map(c => strength(c, g));
    const top = [0, 1, 2, 3, 4].map(e => DECK.map((_, i) => i).filter(i => eff[i] === e).sort((a, b) => str[b] - str[a]));
    TABLES[g] = { g, eff, str, top };
}
export const tableOf = (game) => TABLES[game];

// ---- 模擬の状態 ----

/**
 * hands：3席の手札（整数）。trick：場のトリック [{ seat, card }]。played：出された札（整数）。
 * declPts：宣言者がここまでに取った点。skatPts：スカートの点（宣言者の点に足す）。skatKnown：宣言者が知っているスカート（整数）
 */
export function makeState({ game, declarer, hands, leader = 0, trick = [], played = [], declPts = 0, declWins = 0, skatPts = 0, skatKnown = [] }) {
    const mark = new Uint8Array(32);
    played.forEach(c => { mark[c] = 1; });
    trick.forEach(t => { mark[t.card] = 1; });
    return {
        g: game, tab: TABLES[game], decl: declarer, hands: hands.map(h => [...h]), trick: trick.map(t => ({ ...t })),
        turn: trick.length > 0 ? (trick.at(-1).seat + 1) % PLAYERS : leader,
        played: mark, declPts, declWins, skatPts, skatKnown, over: false
    };
}

export function cloneState(st) {
    return { ...st, hands: st.hands.map(h => [...h]), trick: st.trick.map(t => ({ ...t })), played: st.played.slice() };
}

function trickWinnerOf(tab, trick) {
    const { eff, str } = tab;
    let best = trick[0];
    const bestTrump = eff[best.card] === TRUMP;
    let trumped = bestTrump;
    const lead = eff[trick[0].card];
    for (let i = 1; i < trick.length; i++) {
        const t = trick[i];
        const e = eff[t.card];
        if (trumped) {
            if (e === TRUMP && str[t.card] > str[best.card]) best = t;
        } else if (e === TRUMP) {
            best = t;
            trumped = true;
        } else if (e === lead && str[t.card] > str[best.card]) {
            best = t;
        }
    }
    return best;
}

// 札を1枚出す（トリックが終わったら、取った人と点を数える）
export function stepCard(st, seat, card) {
    const hand = st.hands[seat];
    hand.splice(hand.indexOf(card), 1);
    st.trick.push({ seat, card });
    st.played[card] = 1;
    if (st.trick.length < PLAYERS) {
        st.turn = (seat + 1) % PLAYERS;
        return;
    }
    const win = trickWinnerOf(st.tab, st.trick);
    if (win.seat === st.decl) {
        st.declWins++;
        st.declPts += st.trick.reduce((s, t) => s + PTS[t.card], 0);
    }
    st.trick = [];
    st.turn = win.seat;
    if (st.g === 'N' && win.seat === st.decl) st.over = true;
    if (st.hands[win.seat].length === 0) st.over = true;
}

export function legalOf(st, seat) {
    const hand = st.hands[seat];
    if (st.trick.length === 0) return hand;
    const lead = st.tab.eff[st.trick[0].card];
    const follow = hand.filter(c => st.tab.eff[c] === lead);
    return follow.length > 0 ? follow : hand;
}

// 最後まで、全員が pickCard で打つ
export function rollout(st) {
    let nodes = 0;
    while (!st.over) {
        const seat = st.turn;
        const legal = legalOf(st, seat);
        stepCard(st, seat, st.eager?.[seat] ? pickEager(st, legal) : pickCard(st, seat, legal));
        nodes++;
    }
    return nodes;
}

// 強い札を惜しまない席の打ち方（模擬の中だけ。公開の出し方からそう見えた席に使う）
function pickEager(st, legal) {
    return maxBy(legal, c => st.tab.str[c] * 100 + PTS[c]);
}

// ---- 決まった打ち方（模擬の中の全員と、ふつうの CPU が使う） ----

const minBy = (list, f) => {
    let best = list[0];
    let bv = f(best);
    for (let i = 1; i < list.length; i++) {
        const v = f(list[i]);
        if (v < bv) { best = list[i]; bv = v; }
    }
    return best;
};
const maxBy = (list, f) => minBy(list, c => -f(c));

// 手放したい度合い（小さいほど先に手放す）：切り札は最後、点の少ない札を先に
const costOf = (st, c) => (st.tab.eff[c] === TRUMP ? 1000 : 0) + PTS[c] * 10 + st.tab.str[c];

// 強い札（そのスートで、まだ出ていない札の中で一番強い。自分が持っている強い札は数えない）
function isMaster(st, seat, c) {
    const list = st.tab.top[st.tab.eff[c]];
    const hand = st.hands[seat];
    const known = seat === st.decl ? st.skatKnown : null;
    for (let i = 0; i < list.length; i++) {
        const d = list[i];
        if (d === c) return true;
        if (!st.played[d] && !hand.includes(d) && !(known && known.includes(d))) return false;
    }
    return true;
}

// 見えていない切り札の数
function unseenCount(st, seat, e) {
    const list = st.tab.top[e];
    const hand = st.hands[seat];
    const known = seat === st.decl ? st.skatKnown : null;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
        const d = list[i];
        if (!st.played[d] && !hand.includes(d) && !(known && known.includes(d))) n++;
    }
    return n;
}

export function pickCard(st, seat, legal) {
    if (legal.length === 1) return legal[0];
    return st.g === 'N' ? pickNull(st, seat, legal) : pickSuit(st, seat, legal);
}

function pickSuit(st, seat, legal) {
    const { eff, str } = st.tab;
    const isDecl = seat === st.decl;
    const trick = st.trick;

    if (trick.length === 0) {
        if (isDecl) {
            const trumps = legal.filter(c => eff[c] === TRUMP);
            const out = unseenCount(st, seat, TRUMP);
            if (trumps.length > 0 && out > 0) {
                const top = maxBy(trumps, c => str[c]);
                if (isMaster(st, seat, top) || (trumps.length >= 3 && trumps.length >= out)) return top;
            }
            const masters = legal.filter(c => isMaster(st, seat, c));
            if (masters.length > 0) return maxBy(masters, c => PTS[c] * 10 + str[c]);
            const side = legal.filter(c => eff[c] !== TRUMP);
            return minBy(side.length > 0 ? side : legal, c => costOf(st, c));
        }
        // 守り：強い札から（ただし切り札は出さない）。なければ軽い札
        const side = legal.filter(c => eff[c] !== TRUMP);
        const masters = side.filter(c => isMaster(st, seat, c));
        if (masters.length > 0) return maxBy(masters, c => PTS[c] * 10 + str[c]);
        return minBy(side.length > 0 ? side : legal, c => costOf(st, c));
    }

    const lead = eff[trick[0].card];
    const win = trickWinnerOf(st.tab, trick);
    const sameSide = (s) => (s === st.decl) === isDecl;
    const last = trick.length === PLAYERS - 1;
    const tp = trick.reduce((s, t) => s + PTS[t.card], 0);
    const beats = (c) => {
        const e = eff[c];
        const we = eff[win.card];
        if (we === TRUMP) return e === TRUMP && str[c] > str[win.card];
        if (e === TRUMP) return true;
        return e === lead && str[c] > str[win.card];
    };

    if (sameSide(win.seat)) {
        // 味方が取りそうなら、点の高い札を乗せる（最後か、味方の札が一番強いとき）。そうでなければ軽く出す
        const safe = last || isMaster(st, seat, win.card);
        if (safe) return maxBy(legal, c => PTS[c] * 10 - (eff[c] === TRUMP ? 3 : 0) - str[c] * 0.01);
        return minBy(legal, c => costOf(st, c));
    }
    const winners = legal.filter(beats);
    if (winners.length > 0) {
        const cheapest = minBy(winners, c => costOf(st, c));
        if (last) {
            if (tp > 0 || (eff[cheapest] !== TRUMP && PTS[cheapest] < 10)) return cheapest;
        } else {
            const masterWins = winners.filter(c => isMaster(st, seat, c));
            if (masterWins.length > 0) return minBy(masterWins, c => costOf(st, c));
            if (tp >= 10) return cheapest;
        }
    }
    return minBy(legal, c => costOf(st, c));
}

// ヌル：宣言者は取らないように、守りは宣言者に取らせるように
function pickNull(st, seat, legal) {
    const { eff, str } = st.tab;
    const isDecl = seat === st.decl;
    const trick = st.trick;
    if (trick.length === 0) return minBy(legal, c => str[c]);
    if (!isDecl) return minBy(legal, c => str[c]);
    const win = trickWinnerOf(st.tab, trick);
    const lower = legal.filter(c => eff[c] === eff[win.card] && str[c] < str[win.card]);
    if (lower.length > 0) return maxBy(lower, c => str[c]);
    if (eff[legal[0]] === eff[trick[0].card]) return minBy(legal, c => str[c]);   // 続くしかない：安い札で取る
    return maxBy(legal, c => str[c]);                                              // 空いたスート：一番高い札を捨てる
}

// ---- 見えない札の配り直し ----

/**
 * unseen：見えていない札（整数）。slots：[{ seat, count }]（手札を知りたい席）と、スカートの枚数 skatCount。
 * voids：席ごとの「持っていないスート」（0〜4 の番号の配列）。矛盾なく配れなければ、空きの制約をゆるめて配る
 * 返す値：{ hands: 席ごとの手札（slots の席だけ）, skat }
 */
export function determinize({ unseen, slots, skatCount, voids, caps = {}, tab, random }) {
    const cards = unseen.slice();
    const all = [...slots.map(s => ({ ...s })), ...(skatCount > 0 ? [{ seat: -1, count: skatCount }] : [])];
    for (let attempt = 0; attempt < 24; attempt++) {
        // 配る順の乱数：シャッフルしてから、選べる席の少ない札を先に
        for (let i = cards.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [cards[i], cards[j]] = [cards[j], cards[i]];
        }
        const strict = attempt < 23;
        const capped = attempt < 16;     // 上限（見立て）は、空きスートより先にゆるめる
        const allowed = (c, slot) => slot.seat === -1 || !strict || (!(voids[slot.seat] ?? []).includes(tab.eff[c])
            && !(capped && tab.str[c] > (caps[slot.seat]?.[tab.eff[c]] ?? Infinity)));
        const order = strict
            ? cards.map(c => ({ c, n: all.filter(s => allowed(c, s)).length })).sort((a, b) => a.n - b.n).map(x => x.c)
            : cards;
        const left = all.map(s => s.count);
        const got = all.map(() => []);
        let failed = false;
        for (const c of order) {
            const options = [];
            all.forEach((s, i) => { if (left[i] > 0 && allowed(c, s)) options.push(i); });
            if (options.length === 0) { failed = true; break; }
            const pick = options[Math.floor(random() * options.length)];
            got[pick].push(c);
            left[pick]--;
        }
        if (failed) continue;
        const hands = {};
        slots.forEach((s, i) => { hands[s.seat] = got[i]; });
        return { hands, skat: skatCount > 0 ? got[all.length - 1] : [] };
    }
    // どうしても配れないとき（来ないはず）：制約なしで順に配る
    const hands = {};
    let at = 0;
    slots.forEach(s => { hands[s.seat] = cards.slice(at, at + s.count); at += s.count; });
    return { hands, skat: cards.slice(at, at + skatCount) };
}

// ---- 宣言者の捨て札（2枚）の決まった選び方 ----

// 12枚から捨てる2枚（手札の文字列の配列を受け取って、文字列で返す）
export function chooseDiscard(cards12, game) {
    const tab = TABLES[game];
    const idx = toIdx(cards12);
    const NULLR = { 7: 1, 8: 2, 9: 3, T: 4, J: 5, Q: 6, K: 7, A: 8 };
    const score = (c) => {
        const card = DECK[c];
        const suit = card[1];
        if (game === 'N') {
            const same = cards12.filter(x => x[1] === suit);
            const lower = same.filter(x => NULLR[x[0]] < NULLR[card[0]]).length;
            return NULLR[card[0]] - lower * 0.8;
        }
        if (tab.eff[c] === TRUMP) return -100 + tab.str[c] * 0.01;
        const same = idx.filter(x => tab.eff[x] === tab.eff[c]);
        const hasAce = same.some(x => DECK[x][0] === 'A');
        if (card[0] === 'A') return -50;
        const lenBonus = same.length === 1 ? 4 : same.length === 2 ? 3 : same.length === 3 ? 1 : 0;
        const protectedTen = card[0] === 'T' && hasAce;
        return PTS[c] + lenBonus - (protectedTen ? 25 : 0) - (hasAce ? 3 : 0);
    };
    return [...idx].sort((a, b) => score(b) - score(a)).slice(0, 2).map(i => DECK[i]);
}

// ---- 評価 ----

// 宣言者から見た模擬の結果の良さ
export function declarerUtility(st) {
    if (st.g === 'N') return st.declWins > 0 ? -100 : 100;
    const pts = st.declPts + st.skatPts;
    return pts + (pts >= 61 ? 40 : 0) + (pts >= 90 ? 15 : 0) - (pts <= 30 ? 15 : 0);
}

// 席 seat（守りか宣言者か）から見た良さ
export const utilityFor = (st, seat) => (seat === st.decl ? declarerUtility(st) : -declarerUtility(st));

const sumIdx = (list) => list.reduce((s, c) => s + PTS[c], 0);

/**
 * 宣言者の12枚（か、ハンドの10枚）で、ゲーム game を遊んだときの結果の見積もり
 * hand10：捨てたあとの手札（文字列）。hidden：{ hands: [自分以外の2席の手札（整数）], skat（整数）}。seat：宣言者の席、leader：先手の席
 * 返す値：{ won, delta }（ビッドを守れたかも含む）
 */
export function simulateDeclared({ game, seat, leader, hand10, discarded, others, skatPts, bid, spitzenCards, isHand }) {
    const hands = [[], [], []];
    hands[seat] = toIdx(hand10);
    Object.entries(others).forEach(([s, h]) => { hands[Number(s)] = [...h]; });
    const st = makeState({ game, declarer: seat, hands, leader, skatPts, skatKnown: toIdx(discarded) });
    const nodes = rollout(st);
    const res = scoreDeal({
        game, hand: isHand, bid, spitzenCount: spitzen(spitzenCards).count,
        points: st.declPts + st.skatPts, tricks: st.declWins
    });
    return { won: res.won, delta: res.delta, nodes };
}

export { sumIdx, PTS, sortHand, HAND_SIZE };
