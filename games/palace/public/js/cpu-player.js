/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札・山札の中身・下の札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 入れ替え：上の札には強い札（A・K・Q…と、いつでも出せる 2・10）を置き、手札には弱い札を残す。
 * 強い札を上の札に置くと、手札が尽きたあとも出せる。ふつう・つよいは、見積もった並びになるまで入れ替えて、終える
 *
 * 札の出し方
 * - つよい：見えていない札を配り直し、候補の手ごとにだれかが上がるまで試し打ちして選ぶ（search.js）。出して上がれるなら、必ず出す
 * - ふつう：出せる札のうち、最も弱い数字を、持っている分だけ出す。2 と 10 は、ほかに出せる札がないときだけ出す
 * - やさしい：ほとんどでたらめ（出せる手から選ぶ）
 * 下の札は、どれを選んでも同じ（見えないので、でたらめに選ぶ）
 * ヒントは、試し打ちをせず、手ごとに点を付けて選ぶ（WEIGHTS。選んだ強さに左右されない）。弱い札から先に出し、2 と 10 は温存し、まとめて出せるだけ出す。
 * 次の人が出せなくなりそうなときは、その数字を出して取らせる（出せる確率は、見えている札から見積もる）
 */

import { RANKS, rankOf, valueOf, isSpecial, canPlayOn, runLength } from './game.js';
import { createGameView, unseenCards } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { evaluate } from './search.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { kind: 'normal' },
    // search：試し打ちの回数の合計・読みの中でたらめに打つ割合・残り枚数の差を足すときの割り算・打ち切る手数
    strong: { kind: 'strong', search: { rollouts: 5000, noise: 0.25, scale: 30, steps: 300 } },
    hint: { kind: 'strong' }, // ヒントの決め方（試し打ちをしない。選べる強さではない）
    random: { kind: 'random' } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

// 今動かす CPU の席（入れ替えのあいだは、まだ終えていない CPU）
export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + 1) * 7919, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logTotal, events: false });
const pick = (list, random) => list[Math.floor(random() * list.length)];

// ヒントの点数の重み（cpu-match で比べて決めた）。4人のときだけ、枚数と弱い札の重みを MANY に替える（4人では、こちらの方が勝った）
export const MANY = { count: 2, low: 2 };
export const WEIGHTS = { count: 1, low: 4, special: 50, burn: 0, deny: 24, denyFar: 0.3, swapTwo: 13.5, swapTen: 11.5, swapPair: 0.5 };

// ---- 出せる手 ----

// ビューの席が今出せる手：同じ数字ごとに、1枚から持っている分まで。弱い数字の順
export function legalPlays(view) {
    const source = view.stage === 'hand' ? view.hand : view.stage === 'up' ? view.players[view.you].up : [];
    const groups = new Map();
    source.filter(card => canPlayOn(card, view.top)).forEach(card => {
        if (!groups.has(rankOf(card))) groups.set(rankOf(card), []);
        groups.get(rankOf(card)).push(card);
    });
    const plays = [];
    [...groups.entries()].sort((a, b) => RANKS.indexOf(a[0]) - RANKS.indexOf(b[0])).forEach(([rank, cards]) => {
        for (let k = 1; k <= cards.length; k++) plays.push({ rank, cards: cards.slice(0, k) });
    });
    return plays;
}

// ---- 次の人が出せる確率 ----

// 札 card が、rank の札のあとに出せるか
const beats = (card, rank) => isSpecial(card) || rank === '2' || valueOf(card) >= RANKS.indexOf(rank) + 2;

// 見えていない札 pool から n 枚を無作為に取ったとき、1枚でも出せる確率
function drawChance(pool, n, rank) {
    n = Math.min(n, pool.length);
    if (n <= 0) return 0;
    const good = pool.filter(card => beats(card, rank)).length;
    let none = 1;
    for (let i = 0; i < n; i++) none *= Math.max(0, pool.length - good - i) / (pool.length - i);
    return 1 - none;
}

// seat の人が、rank の札のあとに出せる札を持っている確率の見積もり
export function chanceCanPlay(view, seat, rank, unseen = unseenCards(view)) {
    const p = view.players[seat];
    if (p.count > 0) {
        const known = view.known[seat];
        if (known.some(card => beats(card, rank))) return 1;
        return drawChance(unseen, p.count - known.length, rank);
    }
    if (p.up.length > 0) return p.up.some(card => beats(card, rank)) ? 1 : 0;
    return drawChance(unseen, 1, rank); // 下の札は、見えない1枚
}

// ---- 手の点数（ヒント） ----

// play を出したあとに焼却になるか
function burns(view, play) {
    if (play.rank === 'T') return true;
    const base = view.pile.length > 0 && rankOf(view.pile.at(-1)) === play.rank ? runLength(view.pile) : 0;
    return base + play.cards.length >= 4;
}

function scorePlay(view, play, unseen) {
    const k = play.cards.length;
    const left = view.players[view.you].left;
    if (k >= left) return 1e6;
    const { count, low } = view.players.length >= 4 ? MANY : WEIGHTS;
    let score = k * count;
    if (isSpecial(play.cards[0])) score -= WEIGHTS.special * k;
    else score -= valueOf(play.cards[0]) * low;
    if (burns(view, play)) return score + WEIGHTS.burn;
    // 次の人が出せなければ、場の札を取らせられる（札が多いほど重い）。相手の札が少ないほど、取らせたい
    const next = (view.you + 1) % view.players.length;
    const urgency = view.players[next].left <= 3 ? 1.6 : WEIGHTS.denyFar;
    const chance = play.rank === '2' ? 1 : chanceCanPlay(view, next, play.rank, unseen);
    score += WEIGHTS.deny * (1 - chance) * Math.min(view.pile.length + k, 10) / 10 * urgency;
    return score;
}

function decideStrong(view, plays, random, search) {
    if (random() < Math.min(0.7, Math.max(0, view.moves - TUNING.slipAfter) / TUNING.slipRamp)) return { type: 'play', cards: pick(plays, random).cards };
    if (search && plays.length > 1) {
        const last = plays.find(play => play.cards.length >= view.players[view.you].left);
        if (last) return { type: 'play', cards: last.cards };
        const values = evaluate(view, plays, random, search);
        return { type: 'play', cards: plays[values.indexOf(Math.max(...values))].cards };
    }
    const unseen = unseenCards(view);
    let best = null;
    plays.forEach(play => {
        const score = scorePlay(view, play, unseen) + random() * 0.01;
        if (!best || score > best.score) best = { play, score };
    });
    return { type: 'play', cards: best.play.cards };
}

// ---- ふつう・でたらめ ----

// ふつうが、最も弱い数字を出す割合（残りは、出せる手からでたらめに選ぶ）。つよいも、手数が slipAfter を超えて長引いたら、だんだんでたらめな手を混ぜる（同じ局面の繰り返しを断つ。ふつうの対戦では届かない）
export const TUNING = { normalCare: 0.6, slipAfter: 160, slipRamp: 400 };

function decideNormal(view, plays, random) {
    const plain = plays.filter(play => !isSpecial(play.cards[0]));
    if (plain.length > 0) {
        if (random() >= TUNING.normalCare) return { type: 'play', cards: pick(plain, random).cards };
        // 最も弱い数字を、持っている分だけ
        const rank = plain[0].rank;
        return { type: 'play', cards: plain.filter(play => play.rank === rank).at(-1).cards };
    }
    // 特別な札だけ：場の札が多いなら 10 で焼却、そうでなければ 2
    const ten = plays.find(play => play.rank === 'T');
    const two = plays.find(play => play.rank === '2');
    if (ten && (view.pile.length >= 4 || !two)) return { type: 'play', cards: ten.cards.slice(0, 1) };
    return { type: 'play', cards: two.cards.slice(0, 1) };
}

function decideRandom(view, plays, random) {
    return { type: 'play', cards: pick(plays, random).cards };
}

// ---- 入れ替え ----

// 上の札に置きたい度合い（高いほど上の札に）。2・10 は、いつでも出せるので上の札でも手札でも役に立つ
const upScore = (card, count) => (rankOf(card) === '2' ? WEIGHTS.swapTwo : rankOf(card) === 'T' ? WEIGHTS.swapTen : valueOf(card)) + (count >= 2 ? WEIGHTS.swapPair : 0);

// 手札と上の札の6枚から、上の札にする3枚を決め、まだ入れ替えるべきものがあればその1組を返す
function nextSwap(view, kind) {
    const up = view.players[view.you].up;
    const all = [...view.hand, ...up];
    const counts = {};
    all.forEach(card => { counts[rankOf(card)] = (counts[rankOf(card)] ?? 0) + 1; });
    // ふつうは、数字の大きさだけで決める（2 と 10 の使い道は見ない）
    const score = (card) => (kind === 'strong' ? upScore(card, counts[rankOf(card)]) : valueOf(card));
    const ranked = [...all].sort((a, b) => score(b) - score(a) || a.localeCompare(b));
    const wanted = new Set(ranked.slice(0, 3));
    const hand = view.hand.find(card => wanted.has(card));
    const out = up.find(card => !wanted.has(card));
    return hand && out ? { type: 'swap', hand, up: out } : null;
}

function decideSwap(view, random, kind) {
    if (kind === 'random') {
        // でたらめ：半分で終える。そうでなければ、でたらめに1組入れ替える
        if (random() < 0.5) return { type: 'ready' };
        return { type: 'swap', hand: pick(view.hand, random), up: pick(view.players[view.you].up, random) };
    }
    return nextSwap(view, kind) ?? { type: 'ready' };
}

// ビューだけから、その席の次の1手を決める
export function decide(view, random, profile = PROFILES.normal) {
    const chosen = resolve(profile, random);
    if (view.phase === 'swap') return decideSwap(view, random, chosen.kind);
    if (view.stage === 'down') return { type: 'blind', index: Math.floor(random() * view.players[view.you].downCount) };
    const plays = legalPlays(view);
    if (plays.length === 0) return { type: 'take' };
    if (chosen.kind === 'strong') return decideStrong(view, plays, random, chosen.search);
    if (chosen.kind === 'normal') return decideNormal(view, plays, random);
    return decideRandom(view, plays, random);
}

// ---- 入口 ----

// seat の CPU の手
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(viewOf(game, seat), cpuRandom(game, seat), profile);
}

// seat の CPU に1手打たせる。手番（入れ替えのあいだは、終えていない席）でなければ何もしない
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || !game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    // 決められなかったときは、必ず通る手を打つ
    if (game.phase === 'swap') return game.applyCommand(seat, { type: 'ready' });
    if (game.stage(seat) === 'down') return game.applyCommand(seat, { type: 'blind', index: 0 });
    const card = game.playable(seat)[0];
    if (card) return game.applyCommand(seat, { type: 'play', cards: [card] });
    return game.applyCommand(seat, { type: 'take' });
}

// ヒント：自分の番（入れ替えのあいだは、まだ終えていないとき）に、点数の決め方で選ぶ手を返す。その席から見えることだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.hint);
}
