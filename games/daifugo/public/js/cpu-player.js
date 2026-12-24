/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 手札を「組」（階段・同じ数字・1枚）に分けて考える
 *   - 場を取れる組（まだ見えていない札では負けない組・8切りの8・ジョーカー）と、そうでない弱い組を数える
 *   - 弱い組は、自分から始めるときに1つずつ出すしかない。場を取れる組は、番を取り返すのに使う
 *   - 出したあとの手札が、「弱い組 − 1 ≦ 場を取れる組」に近づく手を選ぶ（足りないうちは、強い札を温存してパスする）
 *   - だれかがあがりそうなら、強い札を惜しまずに止める
 * - チーム戦では、味方が場を取っているときは、弱い組で付いていけなければパスする（あがれるならあがる）
 * - easy（やさしい）は、ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）は、弱い組から出し、場には弱い組で付いていく（強い札は手札が減るまで温存）。ときどき誤る。札は数えない
 * - strong（つよい）は、上の考え方で選ぶ（ヒントにも使う）
 */

import {
    JOKER, JOKER_RANK, RANKS, SUITS, DECK, rankOf, suitOf, sortCards, legalPlays, partnerOf, picksOf, isBannedFinish
} from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 },   // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { smart: false, blunder: 0.1 },
    strong: { smart: true, blunder: 0 },
    random: { random: true }    // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

const TOP = RANKS.length - 1;
const PASS_COST = 0.5;        // パスは、何も減らない分だけ損
const BREAK_COST = 0.4;       // 組を崩して出すのは、少し損
const DEFICIT_COST = 10;      // 場を取れる組が1つ足りないごとの損
const DANGER_COUNT = 2;       // だれかの手札がこの枚数以下なら、強い札で止めにいく
const PARTNER_LIMIT = 8;      // 味方の場には、これより弱い組（3〜10。革命中は逆）だけで付いていく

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
    if (view.phase === 'exchange') return { type: 'give', cards: decideGive(view, random, profile) };
    if (view.pending) return { type: 'pick', cards: decidePick(view, random, profile) };
    return decidePlay(view, random, profile);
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
    if (game.phase === 'exchange') {
        const count = game.tribute.find(t => t.rich === seat).count;
        return game.applyCommand(seat, { type: 'give', cards: game.players[seat].hand.slice(0, count) });
    }
    if (game.pending) {
        const hand = game.players[seat].hand;
        return game.applyCommand(seat, { type: 'pick', cards: hand.slice(0, Math.min(game.pending.queue[0].count, hand.length)) });
    }
    if (game.field) return game.applyCommand(seat, { type: 'pass' });
    return game.applyCommand(seat, { type: 'play', cards: [game.players[seat].hand[0]] });
}

// ---- 手札の見方 ----

const contextOf = (view) => ({ field: view.field, reversed: view.revolution !== view.jback, lock: view.lock, rules: view.rules });
const keyOf = (cards) => sortCards(cards).join(' ');
// 強さ（0 が一番弱い。rev：革命中）
const strengthOf = (rank, rev) => (rank === JOKER_RANK ? JOKER_RANK : rev ? TOP - rank : rank);
// 出す形の強さ（階段は、いちばん弱い札で比べる）
const playStrength = (play, rev) => (play.type === 'seq' ? Math.min(strengthOf(play.low, rev), strengthOf(play.high, rev)) : strengthOf(play.rank, rev));

/**
 * 手札を組に分ける：ジョーカー（1枚で持つ）、同じマークで続く3枚以上（ほかに同じ数字のない札だけで作る）、同じ数字
 * 返す値：[{ type, cards, strength（いちばん弱い札の強さ）, low・high（階段） , rank（ほか） }]
 */
export function meldsOf(hand, rev = false, stairs = true) {
    const result = [];
    if (hand.includes(JOKER)) result.push({ type: 'single', cards: [JOKER], rank: JOKER_RANK, strength: JOKER_RANK });
    let rest = hand.filter(c => c !== JOKER);
    const countByRank = RANKS.map((_, rank) => rest.filter(c => rankOf(c) === rank).length);
    (stairs ? SUITS : []).forEach(suit => {
        const ranks = rest.filter(c => suitOf(c) === suit && countByRank[rankOf(c)] === 1).map(rankOf).sort((a, b) => a - b);
        let run = [];
        const close = () => {
            if (run.length >= 3) {
                const cards = run.map(r => RANKS[r] + suit);
                result.push({ type: 'seq', cards, low: run[0], high: run.at(-1), strength: Math.min(strengthOf(run[0], rev), strengthOf(run.at(-1), rev)) });
                rest = rest.filter(c => !cards.includes(c));
            }
            run = [];
        };
        ranks.forEach(r => {
            if (run.length > 0 && r !== run.at(-1) + 1) close();
            run.push(r);
        });
        close();
    });
    RANKS.forEach((_, rank) => {
        const cards = rest.filter(c => rankOf(c) === rank);
        if (cards.length > 0) result.push({ type: cards.length === 1 ? 'single' : 'group', cards, rank, strength: strengthOf(rank, rev) });
    });
    return result;
}

// 場を取れる組か。info：{ unseen（見えていない札の Set。数えないなら null）, rev, rules, maxOpp（相手の手札の一番多い枚数） }
function isControl(meld, info) {
    const { unseen, rev, rules } = info;
    if (meld.cards[0] === JOKER) return true;
    if (rules.eight && meld.cards.some(c => c[0] === '8')) return true;
    const n = meld.cards.length;
    if (!unseen) return meld.type !== 'seq' && meld.strength === TOP; // 数えない：いちばん強い数字だけ
    if (info.maxOpp < n) return true; // その枚数を出せる相手がいない
    const jokerOut = unseen.has(JOKER) ? 1 : 0;
    if (meld.type === 'seq') {
        for (const suit of SUITS) {
            for (let start = 0; start + n <= RANKS.length; start++) {
                const end = start + n - 1;
                if (!(rev ? end < meld.low : start > meld.high)) continue;
                let missing = 0;
                for (let r = start; r <= end; r++) if (!unseen.has(RANKS[r] + suit)) missing++;
                if (missing <= jokerOut) return false;
            }
        }
        return true;
    }
    if (n === 1 && jokerOut) return false;
    for (let rank = 0; rank < RANKS.length; rank++) {
        if (strengthOf(rank, rev) <= meld.strength) continue;
        const held = SUITS.filter(s => unseen.has(RANKS[rank] + s)).length;
        if (held + (n > 1 ? jokerOut : 0) >= n) return false;
    }
    return true;
}

// 手札の重さ（小さいほど、あがりに近い）。足りない「場を取れる組」の数を重く見る
function weigh(hand, info, deficitCost = DEFICIT_COST) {
    if (hand.length === 0) return { score: -1000, deficit: 0, melds: [] };
    const melds = meldsOf(hand, info.rev, info.rules.stairs);
    let controls = 0;
    let others = 0;
    let weak = 0;
    melds.forEach(meld => {
        meld.control = isControl(meld, info);
        if (meld.control) controls++;
        else {
            others++;
            weak += (JOKER_RANK - meld.strength) / JOKER_RANK;
        }
    });
    const deficit = Math.max(0, others - 1 - controls);
    return { score: deficit * deficitCost + melds.length + weak * 0.3, deficit, melds, controls, others };
}

function infoOf(view, smart, hand = view.hand, rev = view.revolution) {
    const opponents = view.players.filter(p => p.id !== view.you && !p.out);
    const unseen = smart ? new Set(DECK.filter(c => !hand.includes(c) && !view.played.includes(c))) : null;
    return { unseen, rev, rules: view.rules, maxOpp: Math.max(0, ...opponents.map(p => p.count)), minOpp: Math.min(99, ...opponents.map(p => p.count)) };
}

// ---- 交換で渡す札 ----

export function decideGive(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    const count = view.give.count;
    const hand = view.hand;
    if (profile.random) return [...hand].sort(() => random() - 0.5).slice(0, count);
    // ふつう：弱い札から（8とジョーカーは残す）
    if (!profile.smart) {
        const keep = hand.filter(c => c === JOKER || (view.rules.eight && c[0] === '8'));
        return [...hand.filter(c => !keep.includes(c)), ...keep].slice(0, count);
    }
    // つよい：渡したあとの手札が一番軽くなる札
    const info = infoOf(view, true, hand, false);
    let best = null;
    const consider = (cards) => {
        const rest = hand.filter(c => !cards.includes(c));
        const score = weigh(rest, { ...info, unseen: new Set(DECK.filter(c => !rest.includes(c))) }).score
            + cards.reduce((s, c) => s + rankOf(c), 0) * 0.01;
        if (!best || score < best.score) best = { cards, score };
    };
    if (count === 1) hand.forEach(c => consider([c]));
    else hand.forEach((a, i) => hand.slice(i + 1).forEach(b => consider([a, b])));
    return best.cards;
}

// ---- 7渡し・10捨てで選ぶ札 ----

export function decidePick(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    const hand = view.hand;
    const count = Math.min(view.pending.count, hand.length);
    if (profile.random) return [...hand].sort(() => random() - 0.5).slice(0, count);
    const rev = view.revolution;
    // ふつう：弱い札から（8とジョーカーは残す。禁止上がりなら、強い札を先に手放す）
    if (!profile.smart) {
        const keep = hand.filter(c => c === JOKER || (view.rules.eight && c[0] === '8'));
        const order = [...hand.filter(c => !keep.includes(c)).sort((a, b) => strengthOf(rankOf(a), rev) - strengthOf(rankOf(b), rev)), ...keep];
        if (view.rules.ban) order.sort((a, b) => isBannedFinish([b], view.rules, rev) - isBannedFinish([a], view.rules, rev));
        return order.slice(0, count);
    }
    return lightest(view, hand, count);
}

// 手札から count 枚を除いたとき、残りが一番軽くなる札
function lightest(view, hand, count) {
    const info = infoOf(view, true, hand);
    let best = null;
    const consider = (cards) => {
        const rest = hand.filter(c => !cards.includes(c));
        let score = weigh(rest, info).score + cards.reduce((s, c) => s + strengthOf(rankOf(c), view.revolution), 0) * 0.01;
        if (stuck(view, rest)) score += 20;
        if (!best || score < best.score) best = { cards, score };
    };
    const choose = (from, picked) => {
        if (picked.length === count) return consider(picked);
        for (let i = from; i <= hand.length - (count - picked.length); i++) choose(i + 1, [...picked, hand[i]]);
    };
    choose(0, []);
    return best.cards;
}

// 禁止上がりで、残りが反則になる札だけか
const stuck = (view, rest) => rest.length > 0 && view.rules.ban && rest.every(c => isBannedFinish([c], view.rules, view.revolution));

// ---- 出す ----

export function decidePlay(view, random, profile = PROFILES.normal) {
    let legal = legalPlays(view.hand, contextOf(view));
    const canPass = !!view.field;
    if (legal.length === 0) return { type: 'pass' };
    // 禁止上がり：反則になる上がり方は避ける（ほかに出せなければパス。場がなければ仕方なく出す）
    const safe = legal.filter(p => p.count !== view.hand.length || !isBannedFinish(p.cards, view.rules, contextOf(view).reversed));
    if (safe.length) legal = safe;
    else if (canPass) return { type: 'pass' };
    profile = resolve(profile, random);
    if (profile.random || random() < profile.blunder) {
        if (canPass && random() < 0.35) return { type: 'pass' };
        return { type: 'play', cards: legal[Math.floor(random() * legal.length)].cards };
    }
    const cards = partnerHolds(view) ? followPartner(view, legal) : profile.smart ? smartPlay(view, legal) : simplePlay(view, legal);
    return cards ? { type: 'play', cards } : { type: 'pass' };
}

// 場の札が、まだあがっていない味方のものか
const partnerHolds = (view) => !!view.team && !!view.field && view.field.seat === partnerOf(view.you)
    && !view.players[view.field.seat].out;

// 味方の場：あがれるならあがる。ほかは、手札の組を崩さず、場を取る力のない弱い札だけ出して、なければパス
function followPartner(view, legal) {
    const all = legal.find(p => p.count === view.hand.length);
    if (all) return all.cards;
    const rev = view.revolution !== view.jback;
    const keys = new Set(meldsOf(view.hand, view.revolution, view.rules.stairs).map(m => keyOf(m.cards)));
    const cheap = legal.filter(p => keys.has(keyOf(p.cards)) && playStrength(p, rev) < PARTNER_LIMIT
        && !p.cards.includes(JOKER) && !(view.rules.eight && p.cards.some(c => c[0] === '8')));
    if (cheap.length === 0) return null;
    return cheap.sort((a, b) => playStrength(a, rev) - playStrength(b, rev))[0].cards;
}

// ふつう：弱い組から出す。場には、組を崩さずに出せる一番弱い組で付いていく。強い札は手札が減るまで温存する
function simplePlay(view, legal) {
    const rev = view.revolution;
    const melds = meldsOf(view.hand, rev, view.rules.stairs);
    // あがれるなら、あがる
    const all = legal.find(p => p.count === view.hand.length);
    if (all) return all.cards;
    if (!view.field) {
        const lead = [...melds].sort((a, b) => a.strength - b.strength || b.cards.length - a.cards.length)[0];
        return lead.cards;
    }
    const keys = new Set(melds.map(m => keyOf(m.cards)));
    const few = view.hand.length <= 5;
    const options = legal.filter(p => keys.has(keyOf(p.cards)) && (few || playStrength(p, rev) < TOP));
    if (options.length === 0) return null;
    return options.sort((a, b) => playStrength(a, rev) - playStrength(b, rev))[0].cards;
}

// つよい：出したあとの手札の重さで選ぶ
function smartPlay(view, legal) {
    const hand = view.hand;
    const info = infoOf(view, true);
    const danger = info.minOpp <= DANGER_COUNT;
    const deficitCost = danger ? 4 : DEFICIT_COST;
    const now = weigh(hand, info, deficitCost);
    const meldKeys = new Map(now.melds.map(m => [keyOf(m.cards), m]));
    const leading = !view.field;
    let best = leading ? null : { cards: null, score: now.score + (danger ? 3.5 : PASS_COST) };
    for (const play of legal) {
        let rest = hand.filter(c => !play.cards.includes(c));
        if (rest.length === 0) return play.cards;
        // 7渡し・10捨ては、そのあと手放せる分を除いた手札で見る
        const extra = picksOf(play.cards, view.rules).reduce((n, p) => n + p.count, 0);
        if (extra >= rest.length) return play.cards;
        if (extra) rest = rest.slice(extra);
        // 革命が起きるなら、起きたあとの強さで手札を見る
        const flips = view.rules.revolution && play.type === 'group' && play.count >= 4;
        const after = weigh(rest, flips ? { ...info, rev: !view.revolution } : info, deficitCost);
        let score = after.score;
        if (stuck(view, rest)) score += 8;
        const meld = meldKeys.get(keyOf(play.cards));
        if (!meld) score += BREAK_COST;
        if (leading) {
            // 場を取れる組で始めて、まだあがり切れる形なら、確実なのでそちらを先に
            if (meld?.control && after.deficit === 0 && after.others <= 1) score -= 5;
            // あと1枚・2枚の相手がいるときは、その枚数で弱い組から始めない
            if (!meld?.control && play.count <= info.minOpp && info.minOpp <= DANGER_COUNT) score += 6 - playStrength(play, view.revolution) * 0.3;
        }
        if (!best || score < best.score) best = { cards: play.cards, score };
    }
    return best.cards;
}

// ヒント：人が操作する番（渡す札・出す札）に、CPU（つよい）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
