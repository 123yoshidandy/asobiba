/**
 * CPU の読み（DOM に依存しない）。見るのは、その席のビューだけ
 * - 役の選び方：宣言できる役のうち、一番点の高いもの
 * - 山札があるあいだ（basicPlay）：役の材料になる札は手放さず、点札のあるトリックは取りにいく。
 *   つよいは、役を出せるトリックも取りにいき、切り札以外の A から始める
 * - 山札がなくなってから（exactPlay）：相手の手札が、見えていない札から全部わかるので、最後まで読み切る（点札の差が最大になる手）
 */

import { DECK, suitOf, rankPower, counterOf, beats, legalCards, countCards, availableMelds, meldSpecs, LAST_TRICK_POINTS } from './game.js';

const pts = counterOf;

export const bestMeld = (options) => options.reduce((best, m) => (!best || m.points > best.points ? m : best), null);

// ---- 見えている札 ----

// 見えていない札（相手の手札と山札）。自分の手札と出た札を引く
export function unseenCards(view) {
    const counts = countCards(DECK);
    [...view.hand, ...view.played].forEach(c => { if (counts[c] > 0) counts[c]--; });
    return Object.entries(counts).flatMap(([card, n]) => Array(n).fill(card));
}

// ---- 役の見込み ----

// 手札から作れる役の見込みの値。そろった役は、あとで出せる分（0.6掛け）、もう少しでそろう役は、近さに応じて
export function potential(hand, declared, trump, weight = 1) {
    const counts = countCards(hand);
    let total = 0;
    meldSpecs(trump).forEach(spec => {
        if (declared.includes(spec.kind) && spec.kind !== 'dix') return;
        if (spec.blockedBy?.some(k => declared.includes(k))) return;
        const needed = Object.entries(spec.need);
        const have = needed.reduce((s, [card, n]) => s + Math.min(n, counts[card] ?? 0), 0);
        const all = needed.reduce((s, [, n]) => s + n, 0);
        if (have === all) total += spec.points * 0.6;
        else if (spec.points >= 20 && have >= all - 2) total += spec.points * 0.25 * (have / all) ** 2 * weight;
    });
    return total;
}

const without = (hand, card) => {
    const copy = [...hand];
    copy.splice(copy.indexOf(card), 1);
    return copy;
};

// その札を出したあとの手札で、トリックを取ったら宣言できる一番高い役の点
const meldAfter = (view, card) => {
    const declared = view.players[view.you].melds.map(m => m.kind);
    return bestMeld(availableMelds(without(view.hand, card), declared, view.trump))?.points ?? 0;
};

const lowest = (cards, score) => cards.reduce((a, b) => (score(b) < score(a) ? b : a));

// ---- 山札があるあいだ ----

// 基本の出し方（山札がなくなって読み切れないときにも使う）。見えている札だけで決める
// opts.keep：役の材料を手放さない度合い、opts.chase：役を出せるトリックを取りにいくか（つよいが使う）
export function basicPlay(view, { keep: keepWeight = 0.5, chase = false } = {}) {
    const legal = view.legal;
    const trump = view.trump;
    if (legal.length === 1) return legal[0];
    const declared = view.players[view.you].melds.map(m => m.kind);
    const base = potential(view.hand, declared, trump);
    // 役の材料になる札は、手放したくない
    const keep = (c) => base - potential(without(view.hand, c), declared, trump);
    const dump = (c) => pts(c) * 3 + keep(c) * keepWeight + (suitOf(c) === trump ? 12 + rankPower(c) : 0) + rankPower(c) * 0.3;
    if (view.trick.length === 0) {
        if (view.stockCount === 0) {
            // 山札がなくなったあと：切り札以外の A があれば先に出す
            const aces = legal.filter(c => c[0] === 'A' && suitOf(c) !== trump);
            if (aces.length > 0) return aces[0];
        } else if (chase && meldAfter(view, legal[0]) !== undefined) {
            // 出せる役があるなら、取れそうな札（切り札以外の A）で先にトリックを取りにいく
            const aces = legal.filter(c => c[0] === 'A' && suitOf(c) !== trump && keep(c) < 20);
            if (aces.length > 0 && bestMeld(view.options?.length ? view.options : availableMelds(view.hand, declared, trump))) return aces[0];
        }
        return lowest(legal, dump);
    }
    const lead = view.trick[0].card;
    const winners = legal.filter(c => beats(c, lead, trump));
    const worth = pts(lead) >= 10 || view.stockCount === 0 || (pts(lead) >= 4 && suitOf(lead) !== trump)
        || (chase && winners.some(c => meldAfter(view, c) >= 20));
    if (winners.length > 0 && worth) {
        return lowest(winners, c => rankPower(c) + (suitOf(c) === trump ? 10 : 0) + (chase ? keep(c) * 0.2 : 0));
    }
    return lowest(legal, dump);
}

// ---- 山札がなくなってから ----

// 状態から、手番の側の「これからの点札の差」の最大（自分 − 相手）を返す。自分 = 0
function solve(h, turn, lead, trump, budget, alpha, beta, depthLast) {
    if (budget.nodes-- <= 0) { budget.out = true; return 0; }
    const hand = h[turn];
    if (hand.length === 0) return 0;
    const moves = legalCards(hand, lead ? [{ seat: 1 - turn, card: lead }] : [], trump, true);
    let best = turn === 0 ? -Infinity : Infinity;
    // 手の順：勝てる札を先に（刈り込みが効く）
    const ordered = lead ? [...moves].sort((a, b) => Number(beats(b, lead, trump)) - Number(beats(a, lead, trump)) || pts(a) - pts(b)) : [...moves].sort((a, b) => pts(b) - pts(a));
    for (const card of ordered) {
        const next = [h[0], h[1]];
        next[turn] = without(hand, card);
        let value;
        if (!lead) {
            value = solve(next, 1 - turn, card, trump, budget, alpha, beta, depthLast);
        } else {
            const win = beats(card, lead, trump) ? turn : 1 - turn;
            const gain = pts(card) + pts(lead) + (next[0].length === 0 && next[1].length === 0 ? LAST_TRICK_POINTS : 0);
            value = (win === 0 ? gain : -gain) + solve(next, win, null, trump, budget, alpha, beta, depthLast);
        }
        if (budget.out) return 0;
        if (turn === 0) { best = Math.max(best, value); alpha = Math.max(alpha, best); } else { best = Math.min(best, value); beta = Math.min(beta, best); }
        if (beta <= alpha) break;
    }
    return best;
}

// 相手の手札が全部わかっているとき、最後まで読んで札を選ぶ。読み切れなければ null
export function exactPlay(view, nodes = 400000) {
    if (view.stockCount !== 0 || view.hand.length > 9) return null;
    const opp = view.players[1 - view.you];
    const unseen = unseenCards(view);
    if (unseen.length !== opp.count) return null;
    const trump = view.trump;
    const lead = view.trick[0]?.card ?? null;
    const budget = { nodes, out: false };
    let bestCard = null;
    let bestValue = -Infinity;
    const moves = view.legal;
    for (const card of moves) {
        const mine = without(view.hand, card);
        let value;
        if (!lead) {
            value = solve([mine, unseen], 1, card, trump, budget, -Infinity, Infinity);
        } else {
            const win = beats(card, lead, trump) ? 0 : 1;
            const gain = pts(card) + pts(lead) + (mine.length === 0 && unseen.length === 0 ? LAST_TRICK_POINTS : 0);
            value = (win === 0 ? gain : -gain) + solve([mine, unseen], win, null, trump, budget, -Infinity, Infinity);
        }
        if (budget.out) return null;
        if (value > bestValue) { bestValue = value; bestCard = card; }
    }
    return bestCard;
}

