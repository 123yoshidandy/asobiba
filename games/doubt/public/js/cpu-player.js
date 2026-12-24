/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札の中身はのぞかない。出したカードの中身も知らない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * ダウトを言うか（言われた数字・枚数が、本当らしいか）
 * - 自分の手札にあるその数字（とジョーカー）の枚数から、残りの枚数を数える。残りより多く出していたら、必ずうそ
 * - そうでなければ、出した人の手札にその数字が枚数分あった確からしさ（超幾何分布）と、本当を言う癖から、うその確率を見積もる
 * - 最後の手札を出した人には、ほぼ必ずダウトを言う（本当なら負けは決まるが、言わなければ必ず負ける）
 * - つよい：場に出ている同じ数字の宣言、席ごとの本当・うその記録（ダウトで開いた分）、開いてわかったカードも使う。
 *   自分の手札が少ないときは慎重に、出した人の手札が少ないときは積極的に言う
 * - ふつう：自分の手札と枚数だけ。ときどきぶれる
 * - やさしい：ほとんどでたらめ
 *
 * 宣言を選べる遊び方（view.near）：持っている枚数がいちばん多い数字を宣言する。どれもなければ、場に宣言の少ない数字でうそをつく。
 *   相手は3つから選べるので、本当らしさを高めに見積もる
 *
 * 何を出すか
 * - 言われた数字を持っていれば、全部出す（正直）。持っていなければ、うそを1枚出す
 * - つよい：ジョーカーは場が重いときと終盤に使う。うそに使うカードは、同じ数字が1枚だけで、自分の番が近い数字から外れたものを選ぶ
 * - ふつう：ジョーカーをよく使う。うそに使うカードは、ほぼでたらめ（1枚だけの数字を選びやすい）
 */

import { RANKS, isJoker, rankIndex, rankChoices, MAX_PLAY } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { model: 'basic', certain: 0.9, lastCard: 0.8, threshold: 0.58, noise: 0.12, jokerUse: 0.6, bluffTwo: 0.2, planning: false },
    strong: { model: 'full', certain: 1, lastCard: 1, threshold: 0.8, noise: 0, jokerUse: 1, bluffTwo: 0, planning: true },
    random: { random: true, doubt: 0.15 } // でたらめに出し、でたらめにダウトを言う（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

// 今動かす CPU の席：手番の CPU か、ダウトの返事を待っている CPU（人の返事がそろってから。先に言った人が有効なので、出した人の次の席から順に）
export function cpuActors(game) {
    if (game.isOver()) return [];
    if (game.phase === 'play') return game.players[game.turn]?.isCPU ? [game.turn] : [];
    if (game.waitingHumans().length > 0) return [];
    const count = game.players.length;
    const from = game.pending.seat;
    const order = Array.from({ length: count - 1 }, (_, i) => (from + 1 + i) % count);
    const seat = order.find(id => game.answers[id] === null && game.players[id].isCPU);
    return seat === undefined ? [] : [seat];
}

function cpuRandom(game, seat, salt = 0) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + salt * 7919), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logTotal, events: false });
const pickOne = (list, random) => list[Math.floor(random() * list.length)];

// ---- 確からしさ ----

// C(n, k)（n は 54 まで。小数で足りる）
function binom(n, k) {
    if (k < 0 || k > n) return 0;
    let result = 1;
    for (let i = 1; i <= k; i++) result = result * (n - k + i) / i;
    return result;
}

// 全部で total 枚のうち good 枚が当たりのとき、draws 枚を引いて、当たりが atLeast 枚以上になる確率
export function hyperTail(total, good, draws, atLeast) {
    if (atLeast <= 0) return 1;
    let p = 0;
    for (let k = atLeast; k <= Math.min(good, draws); k++) {
        if (draws - k > total - good) continue;
        p += binom(good, k) * binom(total - good, draws - k) / binom(total, draws);
    }
    return Math.min(1, p);
}

const countRank = (hand, rank) => hand.filter(card => !isJoker(card) && rankIndex(card) === rank).length;

// 出された札が、その数字の札だけでできている確率の見積もり：{ certain: 必ずうそ, pLie }
export function liePossibility(view, profile) {
    const { pending, hand, players } = view;
    const rank = pending.rank;
    const n = pending.count;
    const ownRank = countRank(hand, rank);
    const ownJokers = hand.filter(isJoker).length;
    // その数字として出せる札（4枚とジョーカー）のうち、自分が持っていない分
    let outside = 4 + view.jokers - ownRank - ownJokers;
    const certain = n > outside;
    if (certain) return { certain: true, pLie: 1 };
    const total = 52 + view.jokers;
    const unknown = total - hand.length;
    const claimant = players[pending.seat];
    const before = claimant.count + n;           // 出す前の手札の枚数
    const full = profile.model === 'full';
    if (full) {
        // 場に出ている同じ数字の宣言は、半分以上は本当とみなして、出した人の手札にあるはずの分から引く
        const earlier = view.claims.slice(0, -1).filter(c => c.rank === rank).reduce((sum, c) => sum + c.count, 0);
        outside = Math.max(n, outside - Math.round(earlier * 0.6));
    }
    let pCan = hyperTail(unknown, outside, Math.min(before, unknown), n);
    // 宣言を選べるときは、出した人は持っている数字を選んでいることが多い
    if (view.near) pCan = 1 - (1 - pCan) ** 2;
    if (full) {
        const known = view.exposed[pending.seat].filter(card => isJoker(card) || rankIndex(card) === rank).length;
        if (known >= n) pCan = 1;
    }
    const shown = claimant.shown;
    const honest = full ? (shown.truth + 2) / (shown.truth + shown.lie + 2.4) : 0.83;
    // 枚数が多いうそは、めったにない。出した人が、枚数の多いうそをついたことがあれば重みを上げ、本当を出し続けていれば下げる
    const base = full ? [1, 1, 0.15, 0.05, 0.02] : [1, 1, 0.4, 0.2, 0.1];
    const weight = n >= 2 ? Math.min(1, base[Math.min(n, 4)] * (1 + 3 * shown.multiLie) / (1 + 2 * shown.multiTruth)) : 1;
    const truthful = pCan * honest;
    const lie = (1 - truthful) * weight;
    return { certain: false, pLie: lie / (truthful + lie) };
}

// ---- ダウト ----

// 長引いた対戦（出した回数が多い）ほど大きくなる、判断のぶれ
const drift = (view) => Math.min(1, Math.max(0, (view.plays - 150) / 300));

// 'doubt' か 'pass'
export function decideAnswer(view, random, profile = PROFILES.normal) {
    const { pending, players, you } = view;
    if (profile.random) return random() < profile.doubt ? 'doubt' : 'pass';
    const claimant = players[pending.seat];
    if (claimant.count === 0) return random() < profile.lastCard ? 'doubt' : 'pass';
    const { certain, pLie } = liePossibility(view, profile);
    if (certain) return random() < profile.certain ? 'doubt' : 'pass';
    let threshold = profile.threshold;
    if (profile.planning) {
        // 自分の手札が少ないとき、引き取るのは痛い。出した人があがりに近いときは、止めたい
        if (players[you].count <= 3) threshold += 0.1;
        if (claimant.count <= 2) threshold -= 0.08;
    }
    // 長引いた対戦では、同じ形の繰り返しから抜けるために、ぶれを大きくする
    const noisy = pLie + (random() - 0.5) * 2 * (profile.noise + drift(view));
    return noisy > threshold ? 'doubt' : 'pass';
}

// ---- 出す ----

// これから自分が言うことになる数字（今の次の番から数えて、3回分）
function upcomingRanks(view) {
    if (view.near) return [view.rank, (view.rank + 1) % RANKS.length, (view.rank + RANKS.length - 1) % RANKS.length];
    const count = view.players.length;
    const away = (view.you - view.turn + count) % count;
    const first = view.phase === 'challenge' && away === 0 ? count : away;
    return [0, 1, 2].map(k => (view.rank + first + k * count) % RANKS.length);
}

// 手札を残す価値（小さいほど、うそに使って捨てたい）。同じ数字の枚数が多いほど、自分の番の数字に近いほど、残したい
function keepValue(card, hand, upcoming) {
    if (isJoker(card)) return 100;
    const rank = rankIndex(card);
    const group = countRank(hand, rank);
    const soon = upcoming.reduce((sum, r, k) => (r === rank ? sum + [3, 1.5, 0.8][k] : sum), 0);
    return group + soon;
}

// 手札の何番目を出すか（言われた数字に合う札があるか、うそをつくか）
export function decidePlay(view, random, profile = PROFILES.normal) {
    const { hand, rank } = view;
    const all = hand.map((_, i) => i);
    const exact = all.filter(i => !isJoker(hand[i]) && rankIndex(hand[i]) === rank);
    const jokers = all.filter(i => isJoker(hand[i]));
    if (profile.random) {
        const count = Math.min(hand.length, pickOne([1, 1, 1, 1, 2, 2, 3, 4], random));
        const pool = [...all];
        return Array.from({ length: count }, () => pool.splice(Math.floor(random() * pool.length), 1)[0]).sort((a, b) => a - b);
    }
    const honest = [...exact, ...jokers];
    // 全部本当で出し切れるなら、出す
    if (hand.length <= MAX_PLAY && honest.length === hand.length) return all;
    if (exact.length > 0) return exact.slice(0, MAX_PLAY);
    if (jokers.length > 0) {
        const heavy = view.pileCount >= 6 || hand.length <= 6;
        if (profile.planning ? heavy : random() < profile.jokerUse) return [jokers[0]];
    }
    // うそをつく：捨ててよい札を選ぶ（ジョーカーは最後まで残す）
    const upcoming = upcomingRanks(view);
    const spare = all.filter(i => !isJoker(hand[i]));
    if (spare.length === 0) return [jokers[0]];
    const ranked = profile.planning
        ? [...spare].sort((a, b) => keepValue(hand[a], hand, upcoming) - keepValue(hand[b], hand, upcoming) || a - b)
        : [...spare].sort((a, b) => countRank(hand, rankIndex(hand[a])) - countRank(hand, rankIndex(hand[b])) || random() - 0.5);
    const count = hand.length >= 8 && random() < profile.bluffTwo ? 2 : 1;
    return ranked.slice(0, Math.min(count, ranked.length)).sort((a, b) => a - b);
}

// 出す手を、宣言する数字ごと決める（{ indices, rank? }）
export function decideTurn(view, random, profile = PROFILES.normal) {
    if (!view.near) return { indices: decidePlay(view, random, profile) };
    const choices = rankChoices(view);
    let rank;
    if (profile.random) rank = pickOne(choices, random);
    else {
        const held = choices.map(r => countRank(view.hand, r));
        const most = Math.max(...held);
        // 持っていない（うそ）ときは、場の宣言が少ない数字ほど、ばれにくい
        const claimed = choices.map(r => view.claims.filter(c => c.rank === r).reduce((sum, c) => sum + c.count, 0));
        const score = choices.map((_, i) => (most > 0 ? held[i] * 10 : -claimed[i]) + (profile.planning ? -claimed[i] * 0.1 : random() * 2));
        rank = choices[score.indexOf(Math.max(...score))];
    }
    return { indices: decidePlay({ ...view, rank }, random, profile), rank };
}

// ---- 手を決める ----

// その席が今打てる手（{ type, … }）。なければ null
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const random = cpuRandom(game, seat);
    const resolved = resolve(profile, random);
    const view = viewOf(game, seat);
    if (game.phase === 'play' && game.turn === seat) return { type: 'play', ...decideTurn(view, random, resolved) };
    if (game.phase === 'challenge' && game.answers[seat] === null) return { type: decideAnswer(view, random, resolved) };
    return null;
}

// 1手進める。進んだら true。at は、オンライン対戦でサーバーが受けた時刻（出した手に付ける）
export function runCpuStep(game, seat, profile = PROFILES.normal, { at = null } = {}) {
    const command = chooseCpuCommand(game, seat, profile);
    if (!command) return false;
    if (command.type === 'play') command.at = at;
    return game.applyCommand(seat, command);
}

// ヒント（おすすめの手）：つよいの決め方（選んだ強さに左右されない）
export function suggest(game, seat) {
    if (game.isOver() || !game.players[seat]) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

