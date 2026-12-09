/**
 * 賭け先ごとの期待値（賭け金1あたりの増減。−0.0106 なら、長い目で 1.06% 減る）
 * シューの組数から、配り方（第3カードの決まりも含めて）をすべて数えて出す（DOM にも乱数にも依存しない）
 * 札の数え方ごとの枚数（0 は16枚×組数、1〜9 は4枚×組数）から、引かれた札を戻さずに数える
 * ペアは、最初の2枚が同じランクになる確率（組数から決まる）
 */

import { playerDraws, bankerDraws, TIE_PAYOUT, PAIR_PAYOUT } from './game.js';

const cache = new Map();

// 組数 decks のシューで、プレイヤー・バンカー・タイが勝つ確率（と、バンカーが 6 で勝つ確率）
export function outcomeOdds(decks) {
    if (cache.has(decks)) return cache.get(decks);
    const counts = Array.from({ length: 10 }, (_, v) => (v === 0 ? 16 : 4) * decks);
    let remaining = 52 * decks;
    const odds = { player: 0, banker: 0, tie: 0, bankerSix: 0 };
    // 札を1枚引く全部の場合（確率 p のうち、その札の分）を fn に渡す
    const each = (p, fn) => {
        for (let v = 0; v < 10; v++) {
            if (counts[v] === 0) continue;
            const q = p * counts[v] / remaining;
            counts[v]--;
            remaining--;
            fn(v, q);
            counts[v]++;
            remaining++;
        }
    };
    const finish = (pt, bt, p) => {
        if (pt > bt) odds.player += p;
        else if (bt > pt) {
            odds.banker += p;
            if (bt === 6) odds.bankerSix += p;
        } else odds.tie += p;
    };
    each(1, (p1, a) => each(a, (b1, b) => each(b, (p2, c) => each(c, (b2, d) => {
        const pt = (p1 + p2) % 10;
        const bt = (b1 + b2) % 10;
        if (pt >= 8 || bt >= 8) return finish(pt, bt, d);
        if (playerDraws(pt)) {
            return each(d, (p3, e) => {
                const total = (pt + p3) % 10;
                if (bankerDraws(bt, p3)) each(e, (b3, f) => finish(total, (bt + b3) % 10, f));
                else finish(total, bt, e);
            });
        }
        if (bankerDraws(bt, null)) return each(d, (b3, e) => finish(pt, (bt + b3) % 10, e));
        return finish(pt, bt, d);
    }))));
    cache.set(decks, odds);
    return odds;
}

// 賭け先ごとの期待値。rules：{ decks, commission }
export function betEdges({ decks = 8, commission = 'normal' } = {}) {
    const o = outcomeOdds(decks);
    const pair = (4 * decks - 1) / (52 * decks - 1);
    return {
        player: o.player - o.banker,
        banker: commission === 'none' ? (o.banker - o.bankerSix) + 0.5 * o.bankerSix - o.player : 0.95 * o.banker - o.player,
        tie: TIE_PAYOUT * o.tie - (1 - o.tie),
        playerPair: PAIR_PAYOUT * pair - (1 - pair),
        bankerPair: PAIR_PAYOUT * pair - (1 - pair)
    };
}

// 期待値がいちばん高い賭け先（プレイヤーかバンカー。ほかは、どの設定でも損が大きい）
export function bestSide(rules) {
    const edges = betEdges(rules);
    return edges.banker >= edges.player ? 'banker' : 'player';
}

export const percentText = (edge) => `${edge < 0 ? '−' : '+'}${Math.abs(edge * 100).toFixed(2)}%`;
