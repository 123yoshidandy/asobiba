/**
 * ヒント（最適なホールド）。DOM に触れない
 *
 * 配った5枚から、残す札の組み合わせ32通りすべてについて、引き換えたあとの配当の期待値を計算する。
 * 引き換えの札は、見えていない47枚から重複なしに引くので、すべての組み合わせを数え上げる（乱数は使わない）。
 * 見えていない山札の並び（実際に引く札）は見ない。計算は、手札と賭け枚数と配当表だけで決まる
 *
 * bestHolds(game) → {
 *   holds:  おすすめの残す札の位置（0〜4）,
 *   ev:     そのときの期待値（賭けたクレジットあたりでなく、配当の期待値そのもの。クレジット）,
 *   table:  32通りの { holds, ev }（期待値の高い順）
 * }
 */

import { HAND_SIZE, SUITS, RANKS, payout, handsFor, indexFor } from './game.js';

const DECK = SUITS * RANKS;

// 配当表を役の番号の順に並べる
const payoutByIndex = (bet, paytable) => handsFor(paytable).map(id => payout(id, bet, paytable));

// 残す札 kept と、引く枚数 k から、配当の合計と組み合わせの数を数える
function enumerate(kept, pool, k, pay, handIndex) {
    const hand = [...kept, 0, 0, 0, 0, 0].slice(0, HAND_SIZE);
    const base = kept.length;
    let sum = 0;
    let count = 0;
    const n = pool.length;
    const walk = (depth, from) => {
        if (depth === k) {
            sum += pay[handIndex(hand[0], hand[1], hand[2], hand[3], hand[4])];
            count++;
            return;
        }
        for (let i = from; i <= n - (k - depth); i++) {
            hand[base + depth] = pool[i];
            walk(depth + 1, i + 1);
        }
    };
    walk(0, 0);
    return { sum, count };
}

// 手札 cards（5枚）を、bet 枚賭け・配当表 paytable で引き換えるときの、残し方ごとの期待値
export function holdValues(cards, bet, paytable) {
    const pay = payoutByIndex(bet, paytable);
    const seen = new Set(cards);
    const pool = [];
    for (let card = 0; card < DECK; card++) if (!seen.has(card)) pool.push(card);
    const table = [];
    for (let mask = 0; mask < 1 << HAND_SIZE; mask++) {
        const holds = [];
        for (let i = 0; i < HAND_SIZE; i++) if (mask & (1 << i)) holds.push(i);
        const kept = holds.map(i => cards[i]);
        const { sum, count } = enumerate(kept, pool, HAND_SIZE - kept.length, pay, indexFor(paytable));
        table.push({ holds, ev: sum / count });
    }
    // 期待値の高い順。同じなら、残す札が多い方（引き換えの運に頼らない方）を先にする
    return table.sort((a, b) => b.ev - a.ev || b.holds.length - a.holds.length || a.holds.join().localeCompare(b.holds.join()));
}

export function bestHolds(game) {
    if (game.phase !== 'hold') return { holds: [], ev: 0, table: [] };
    const table = holdValues(game.cards, game.bet, game.paytable);
    return { holds: table[0].holds, ev: table[0].ev, table };
}

// 残し方の説明（'♠A と ♠K を残す'。残す札がなければ「全部引き換える」）
export function holdText(holds, nameOf) {
    if (!holds.length) return '5枚とも引き換える';
    if (holds.length === HAND_SIZE) return '5枚とも残す';
    return `${holds.map(nameOf).join('・')}を残す`;
}
