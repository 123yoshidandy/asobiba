/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札は のぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 宣言（ビッド）：手札の札ごとに「取れる見込み」（その札を出したとき、ほかの人に上回られない確率）を足して、取れるトリック数を見積もる
 *   見込みは、まだ見ていない札の数と、切り札で切られる見込みから出す。最後に宣言する親は、宣言できない数を避けて、見積もりに近い数にする
 * - 出す：宣言との差（あと何トリック取りたいか）で、取りにいくか、取らずに逃げるかを決める（ぴったりで終わるのが目的）
 *   - 取りたいとき：取れる札のうち、あとの人に上回られにくい一番安い札を出す。始めるときは、取れる見込みが一番高い札
 *   - 取りたくないとき（宣言どおりに取り終えた）：場を取らない札のうち一番高い札を出す。始めるときは、取れる見込みが一番低い札
 * - easy（やさしい）は、宣言も出す札も85%がでたらめで、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）は、手札と場の札だけで決める。すでに出た札は覚えず、宣言の見積もりにも出す札にもばらつきがあり、ときどき誤る
 * - strong（つよい）は、出た札を覚え（まだ出ていない札・スートを切らした人）、ほかの人の宣言から手の中を推理して
 *   （宣言を取り終えた人は取りにこない・まだ取りたい人は取りにくる）、ぴったり当てにいく。取れない宣言になったら、
 *   まだ取りたい人の邪魔をする。誤りがない（ヒントにも使う）
 *   実際の手は、見えていない札を配り直して終わりまで打つ読み（search.js）で選ぶ
 */

import { suitOf, rankOf, beats, trickWinner, RANKS } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { searchMove } from './search.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { memory: false, infer: false, blunder: 0.1, bidNoise: 0.9 },
    strong: { search: true, memory: true, infer: true, blunder: 0, bidNoise: 0 },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    const random = cpuRandom(game, seat);
    if (view.phase === 'bid') return { type: 'bid', bid: decideBid(view, random, profile) };
    return { type: 'play', card: decidePlay(view, random, profile) };
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    if (game.phase === 'bid') {
        const bids = game.legalBids(seat);
        return game.applyCommand(seat, { type: 'bid', bid: bids[Math.floor(bids.length / 2)] });
    }
    return game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
}

const lowest = (cards) => cards.reduce((a, b) => (rankOf(b) < rankOf(a) ? b : a));
const highest = (cards) => cards.reduce((a, b) => (rankOf(b) > rankOf(a) ? b : a));
const nearest = (list, x) => list.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));

// ---- 見えている札と、ほかの人の手の見込み ----

// その席から見える札を数える。memory のとき、このラウンドに出た札と、切らしたスートも使う
function knowledge(view, memory) {
    const n = view.players.length;
    const seen = new Set([...view.hand, view.trumpCard, ...view.trick.map(t => t.card), ...(memory ? view.plays.map(p => p.card) : [])]);
    const unseen = (suit) => RANKS.map(r => r + suit).filter(c => !seen.has(c));
    const total = 52 - seen.size;
    const voids = Array.from({ length: n }, () => new Set());
    if (memory) {
        for (let i = 0; i < view.plays.length; i += n) {
            const group = view.plays.slice(i, i + n);
            const led = suitOf(group[0].card);
            group.slice(1).forEach(p => { if (suitOf(p.card) !== led) voids[p.seat].add(led); });
        }
    }
    return { n, unseen, total, voids, trump: view.trump, memory };
}

// 席 q が、自分の札（card）を上回る札を出す見込み。led：場の最初のスート
function beatenBy(view, k, card, q, led, infer) {
    const suit = suitOf(card);
    const hq = view.players[q].count;
    const g = k.total > 0 ? Math.min(1, hq / k.total) : 0; // 見ていない札のうち、q の手にある割合
    const rank = rankOf(card);
    const higher = k.unseen(suit).filter(c => rankOf(c) > rank).length;
    const holds = (count) => 1 - (1 - g) ** count;
    let p;
    if (suit === k.trump) {
        p = holds(higher);
    } else if (suit === led) {
        const known = k.voids[q].has(suit);
        const pVoid = known ? 1 : (1 - k.unseen(suit).length / Math.max(1, k.total)) ** hq;
        const pTrump = k.voids[q].has(k.trump) ? 0 : holds(k.unseen(k.trump).length);
        p = (1 - pVoid) * (known ? 0 : holds(higher)) + pVoid * pTrump;
    } else {
        return 1; // 最初のスートでも切り札でもない札は、取れない
    }
    if (infer) {
        // ほかの人の宣言から推理する：取り終えた人は取りにこない。まだ取りたい人は取りにくる
        const need = view.players[q].bid - view.players[q].tricks;
        p *= need <= 0 ? 0.3 : 1.15;
    }
    return Math.min(1, p);
}

// card を出したとき、seats の誰にも上回られない見込み
function surviveProb(view, k, card, seats, led, infer) {
    return seats.reduce((p, q) => p * (1 - beatenBy(view, k, card, q, led, infer)), 1);
}

// ---- 宣言 ----

// 手札から、取れるトリック数を見積もる（小数）。始めに出せる札ごとの「取れる見込み」の合計に、切り札で切れる分を足す
export function estimateTricks(view) {
    const k = knowledge(view, false);
    const others = view.players.map(p => p.id).filter(q => q !== view.you);
    const hand = view.hand;
    let est = 0;
    const lowTrumps = [];
    hand.forEach(card => {
        const p = surviveProb(view, k, card, others, suitOf(card), false);
        est += p;
        if (suitOf(card) === view.trump && p < 0.5) lowTrumps.push(card);
    });
    // 持っていないスート（と1枚だけのスート）は、低い切り札で切って取れる
    const shortness = ['C', 'D', 'S', 'H'].filter(s => s !== view.trump).reduce((sum, s) => {
        const len = hand.filter(c => suitOf(c) === s).length;
        return sum + (len === 0 ? 1 : len === 1 ? 0.4 : 0);
    }, 0);
    est += Math.min(lowTrumps.length, shortness) * RUFF_VALUE;
    return est;
}
const RUFF_VALUE = 0.5;

// 見積もりの平均（人数ごと・手札の枚数 1〜 ごと。ランダムに配って数えた値）。平均が「手札の枚数 ÷ 人数」になるように合わせるのに使う
const ESTIMATE_MEAN = {
    3: [0.69, 1.09, 1.41, 1.70, 1.86, 1.99, 2.06, 2.11, 2.14, 2.18, 2.21, 2.26, 2.29],
    4: [0.58, 0.89, 1.09, 1.28, 1.37, 1.45, 1.50, 1.51, 1.56, 1.60, 1.66, 1.70],
    5: [0.52, 0.70, 0.87, 1.03, 1.10, 1.14, 1.18, 1.22, 1.26, 1.31]
};

// 取れるトリック数の見積もりを、平均が「手札の枚数 ÷ 人数」になるように合わせる
export function expectedTricks(view) {
    const n = view.players.length;
    const mean = ESTIMATE_MEAN[n]?.[view.handSize - 1];
    return mean ? estimateTricks(view) * (view.handSize / n) / mean : estimateTricks(view);
}

// 見積もりの広がりを、実際の取れ方に合わせる（手札が少ないラウンドは見積もりの差が実際より小さく、多いラウンドは大きい）
export function calibratedTricks(view) {
    const share = view.handSize / view.players.length;
    const spread = 2.1 / (1 + view.handSize / 6);
    return Math.max(0, share + spread * (expectedTricks(view) - share));
}

// 読みで使う：seat の人が cards の手札なら、取れると見積もる数
const guessFor = (view) => (seat, cards) => calibratedTricks({
    you: seat, hand: cards, players: view.players.map(p => ({ id: p.id, count: view.handSize, bid: null, tricks: 0 })),
    trick: [], plays: [], trump: view.trump, trumpCard: view.trumpCard, handSize: view.handSize
});

export function decideBid(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    const legal = view.legalBids;
    const share = view.handSize / view.players.length;
    if (profile.random) return nearest(legal, Math.max(0, Math.min(view.handSize, Math.round(share + (random() * 2 - 1) * 1.2))));
    if (profile.search) return searchMove(view, legal, guessFor(view), random);
    let est = (profile.infer ? calibratedTricks(view) : expectedTricks(view)) + (random() * 2 - 1) * profile.bidNoise;
    if (profile.infer) {
        // 先に宣言した人の合計が大きいほど、自分の取れる数は減る（トリックの数は手札の枚数で決まっている）
        const others = view.players.reduce((sum, p) => sum + (p.bid ?? 0), 0);
        est -= 0.5 * Math.max(0, others + est - view.handSize);
    }
    return nearest(legal, est);
}

// ---- 出す ----

// 取りたいか（win）、取りたくないか（dump）、もう宣言どおりにならないか（spoil）
function modeOf(view, profile) {
    const me = view.players[view.you];
    const need = me.bid - me.tricks;
    const left = view.hand.length;
    if (need === 0) return 'dump';
    if (need < 0 || need > left) return profile.infer ? 'spoil' : 'dump';
    return 'win';
}

export function decidePlay(view, random, profile = PROFILES.normal) {
    const legal = view.legal;
    if (legal.length === 1) return legal[0];
    profile = resolve(profile, random);
    if (profile.random || random() < profile.blunder) return legal[Math.floor(random() * legal.length)];
    if (profile.search) return searchMove(view, legal, guessFor(view), random);
    const k = knowledge(view, profile.memory);
    const mode = modeOf(view, profile);
    return view.trick.length === 0 ? chooseLead(view, k, mode, profile) : chooseFollow(view, k, mode, profile);
}

const others = (view) => view.players.map(p => p.id).filter(q => q !== view.you);

function chooseLead(view, k, mode, profile) {
    const legal = view.legal;
    const rival = others(view);
    const scored = legal.map(card => ({ card, p: surviveProb(view, k, card, rival, suitOf(card), profile.infer) }));
    if (mode === 'win') {
        // 取れる見込みが一番高い札。見込みが並ぶなら、安い札（切り札でない低い札）から使う
        const best = Math.max(...scored.map(s => s.p));
        const near = scored.filter(s => s.p >= best - 0.03).map(s => s.card);
        const side = near.filter(c => suitOf(c) !== view.trump);
        return lowest(side.length > 0 ? side : near);
    }
    // 取りたくない：取れる見込みが一番低い札。並ぶなら、高い札から手放す
    const worst = Math.min(...scored.map(s => s.p));
    return highest(scored.filter(s => s.p <= worst + 0.03).map(s => s.card));
}

function chooseFollow(view, k, mode, profile) {
    const legal = view.legal;
    const trick = view.trick;
    const led = suitOf(trick[0].card);
    const winner = trick.find(t => t.seat === trickWinner(trick, view.trump));
    const win = legal.filter(c => beats(c, winner.card, led, view.trump));
    const lose = legal.filter(c => !beats(c, winner.card, led, view.trump));
    const n = view.players.length;
    const remaining = Array.from({ length: n - trick.length - 1 }, (_, i) => (view.you + 1 + i) % n);
    // 取るのに安い順（切り札でないほうが安い）
    const cost = (c) => (suitOf(c) === view.trump ? 100 : 0) + rankOf(c);
    const cheapest = (cards) => cards.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    // 取りたくないときの、手放す札：取られない札のうち一番高い札（切り札は取っておく）
    const shed = () => {
        if (lose.length === 0) return cheapest(legal);
        const side = lose.filter(c => suitOf(c) !== view.trump);
        return highest(side.length > 0 ? side : lose);
    };
    // 取れない・取りたくない札を出すとき、取っておきたいのは切り札と高い札
    const spare = () => {
        const pool = lose.length > 0 ? lose : legal;
        const side = pool.filter(c => suitOf(c) !== view.trump);
        return lowest(side.length > 0 ? side : pool);
    };

    if (mode === 'win') {
        if (win.length === 0) return spare();
        if (remaining.length === 0) return cheapest(win);
        // あとの人に上回られにくい一番安い札。どれも上回られそうなら、無駄にしない
        const scored = win.map(card => ({ card, p: surviveProb(view, k, card, remaining, led, profile.infer) }));
        const sure = scored.filter(s => s.p >= 0.45).map(s => s.card);
        if (sure.length > 0) return cheapest(sure);
        const best = scored.reduce((a, b) => (b.p > a.p ? b : a));
        if (best.p < 0.2 && lose.length > 0) return spare();
        return best.card;
    }
    if (mode === 'spoil') {
        // もう宣言どおりにならない：まだ取りたい人が場を取りそうなら、取って邪魔をする
        const w = view.players[winner.seat];
        const needs = w.bid - w.tricks;
        if (needs > 0 && needs <= w.count + 1 && win.length > 0) return cheapest(win);
    }
    return shed();
}

// ヒント：人が操作する番（宣言・出す札）に、CPU（揺れのない設定）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
