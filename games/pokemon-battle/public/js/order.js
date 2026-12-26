/**
 * ジムの相手に合う並び順を探す：少ない試合で候補を絞り、選ぶのに使っていないシードで確かめてから勧める
 */

import { playMatch } from './trial.js';
import { createRandom, shuffle } from './random.js';
import { TEAM_SIZE } from './data.js';
import { swapOrder } from './team-board.js';

export const CANDIDATES = 31;            // 今の並びを含む
export const ROUNDS = [                  // 残す数と、そこまでに足す試合数（同じシードの並びで比べる）
    { keep: 8, games: 6 },
    { keep: 3, games: 18 },
    { keep: 1, games: 48 }
];
export const CHECK_GAMES = 150;          // 確かめ直す試合数（今の並びと、勧める並びで同じシード）
const PICK_SEED = 8_100_000;             // 選ぶときのシード（「試す」・ヒント・確かめ直しとは別）
const CHECK_SEED = 8_500_000;

// 候補：順番の番号の列。今の並び、2匹の入れ替えのすべて、逆順、残りは無作為（シードは固定）
export function candidateOrders() {
    const base = Array.from({ length: TEAM_SIZE }, (_, i) => i);
    const list = new Map([[base.join(), base]]);
    const add = (order) => list.set(order.join(), order);
    for (let a = 0; a < TEAM_SIZE; a++) for (let b = a + 1; b < TEAM_SIZE; b++) add(swapOrder(base, a, b));
    add([...base].reverse());
    const random = createRandom(945);
    while (list.size < CANDIDATES) add(shuffle([...base], random));
    return [...list.values()];
}

const total = () => {
    let left = CANDIDATES, sum = CHECK_GAMES * 2;
    for (const { keep, games } of ROUNDS) {
        sum += left * games;
        left = keep;
    }
    return sum;
};
export const ORDER_GAMES = total(); // 全部の試合数（進み具合の表示用）

// 1戦して、自分が勝ったか。1戦はまとめて進め、区切るのは呼ぶ側で1戦ごと（約10ミリ秒）にする
// （1手ごとに区切ると、画面の側で回すときに何倍も遅くなる）
export function winsMatch(team, setup, n) {
    const match = playMatch(team, setup, n);
    let step = match.next();
    while (!step.done) step = match.next();
    return step.value.game.result.winner === 0;
}

// 同じシードの勝ち負けの列から、直すと勝ちに変わった数と負けに変わった数を数え、偶然を超えるか見る
export function isBetter(before, after) {
    let gained = 0, lost = 0;
    before.forEach((won, i) => {
        if (!won && after[i]) gained++;
        if (won && !after[i]) lost++;
    });
    return gained + lost > 0 && (gained - lost - 1) / Math.sqrt(gained + lost) > 1.96;
}

// 並び順を直しても勝率が6割に届かないときだけ、1匹の入れ替えを勧める
export const needsSwap = ({ better, before, after, games, rate }) => (rate ?? (better ? after : before) / games) < 0.6;

/**
 * setup: { team, control, gym }。yield するのは { done, total }
 * 戻り値：{ order, better, before, after, games }。order は勧める順（team の番号の列。見つからなければ null で、選ぶ試合での今の並びの勝率 rate を付ける）
 */
export function* findOrder({ team, control, gym }) {
    let done = 0;
    const arranged = (order) => order.map(i => team[i]);
    const won = (order, seedBase, n) => {
        done++;
        return winsMatch(arranged(order), { control, gym, seedBase }, n);
    };
    let list = candidateOrders().map((order, at) => ({ order, at, wins: 0 }));
    let played = 0;
    for (const { keep, games } of ROUNDS) {
        for (const entry of list) {
            for (let n = played; n < played + games; n++) {
                entry.wins += won(entry.order, PICK_SEED, n);
                yield { done, total: ORDER_GAMES };
            }
        }
        played += games;
        // 同じ勝ち数なら、先に作った候補（今の並び、入れ替え1回）を残す
        list = list.sort((a, b) => b.wins - a.wins || a.at - b.at).slice(0, keep);
    }
    const best = list[0];
    if (best.at === 0) return { order: null, better: false, before: null, after: null, games: CHECK_GAMES, rate: best.wins / played };
    const base = candidateOrders()[0];
    const before = [], after = [];
    for (let n = 0; n < CHECK_GAMES; n++) {
        before.push(won(base, CHECK_SEED, n));
        after.push(won(best.order, CHECK_SEED, n));
        yield { done, total: ORDER_GAMES };
    }
    const count = (list) => list.filter(Boolean).length;
    return { order: best.order, better: isBetter(before, after), before: count(before), after: count(after), games: CHECK_GAMES };
}
