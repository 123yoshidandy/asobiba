/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - easy（やさしい）：ほとんどでたらめに選び（宣言も、出す札も、捨てる札も）、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）：宣言は手札の強さの点数で決める（切り札の候補の枚数・エース・空きのスート。親の味方なら甘く、親の相手なら辛く）。
 *   出し方は基本の戦略：始めるときは、切り札の強い札かエースから。ついていくときは、味方が勝っていれば一番低い札、
 *   そうでなければ勝てる一番低い札、勝てなければ一番低い札。ときどき（1割）でたらめな札を出す
 * - strong（つよい）：出た札の記憶・左ジャックの扱い・ひとりの判断を含めて、見えていない札を配り直して最後まで試し（cpu-search.js）、
 *   組の得点の平均がよい手を選ぶ。ヒントにも使う
 */

import { suitOf, SUITS, SAME_COLOR, effSuit } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { basicPlay, basicDiscard, searchPlay, searchBid, searchDiscard } from './cpu-search.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { bidNoise: 0.3, blunder: 0.1 },
    strong: { samples: 28, orderAt: 0.3, callAt: 0.25, aloneBy: 0.3 },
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
    if (view.phase === 'bid1' || view.phase === 'bid2') return decideBid(view, random, profile);
    if (view.phase === 'discard') return { type: 'discard', card: decideDiscard(view, random, profile) };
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
    if (game.mustCall(seat)) return game.applyCommand(seat, { type: 'call', suit: SUITS.find(s => s !== suitOf(game.upcard)) });
    if (game.phase === 'bid1' || game.phase === 'bid2') return game.applyCommand(seat, { type: 'pass' });
    if (game.phase === 'discard') return game.applyCommand(seat, { type: 'discard', card: game.legalFor(seat)[0] });
    return game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
}

// ---- 宣言 ----

const TRUMP_POINTS = { A: 0.8, K: 0.6, Q: 0.45, T: 0.35, 9: 0.25 };

// 切り札を trump にしたときの手札の強さ（取れそうなトリックの数の目安）
export function handValue(hand, trump) {
    let value = 0;
    let trumps = 0;
    const lengths = Object.fromEntries(SUITS.map(s => [s, 0]));
    hand.forEach(card => {
        const suit = effSuit(card, trump);
        if (suit === trump) {
            trumps++;
            value += card === `J${trump}` ? 1 : card === `J${SAME_COLOR[trump]}` ? 0.9 : TRUMP_POINTS[card[0]];
        } else {
            lengths[suit]++;
            if (card[0] === 'A') value += 0.65;
        }
    });
    // 切り札があるなら、空きのスートや短いスートは切り札で取れる
    if (trumps >= 2) SUITS.filter(s => s !== trump).forEach(s => { value += lengths[s] === 0 ? 0.35 : lengths[s] === 1 ? 0.15 : 0; });
    return value;
}

const ORDER_AT = 2.8;   // 1周目：この点数以上なら、表向きの札のスートを切り札にする
const CALL_AT = 2.9;    // 2周目
const ALONE_AT = 4.5;   // この点数以上なら、ひとりで

export function decideBid(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    const me = view.you;
    const upSuit = suitOf(view.upcard);
    const others = SUITS.filter(s => s !== upSuit);
    // スティック・ザ・ディーラー：2周目の親は、必ず指名する
    const forced = Boolean(view.stick) && view.phase === 'bid2' && view.dealer === me;
    if (profile.random) {
        if (forced) return { type: 'call', suit: others[Math.floor(random() * others.length)], alone: random() < 0.05 };
        if (view.phase === 'bid1') return random() < 0.25 ? { type: 'order', alone: random() < 0.05 } : { type: 'pass' };
        return random() < 0.3 ? { type: 'call', suit: others[Math.floor(random() * others.length)], alone: random() < 0.05 } : { type: 'pass' };
    }
    if (profile.samples) return searchBidDecision(view, random, profile, upSuit, others, forced);
    const noise = () => (random() * 2 - 1) * profile.bidNoise;
    if (view.phase === 'bid1') {
        let hand = view.hand;
        if (view.dealer === me) {
            const six = [...hand, view.upcard];
            const trump = upSuit;
            hand = six.filter(c => c !== basicDiscard(six, trump));
        }
        // 親の味方なら、親が札を取って強くなる。親の相手なら、親を強くしてしまう
        const dealerShift = view.dealer === me ? 0 : (view.dealer + 2) % 4 === me ? 0.5 : -0.35;
        const value = handValue(hand, upSuit) + dealerShift + noise();
        if (value >= ORDER_AT) return { type: 'order', alone: value >= ALONE_AT };
        return { type: 'pass' };
    }
    const best = others.map(suit => ({ suit, value: handValue(view.hand, suit) + noise() })).sort((a, b) => b.value - a.value)[0];
    const lastChance = view.dealer === me ? 0.2 : 0;
    if (forced || best.value + lastChance >= CALL_AT) return { type: 'call', suit: best.suit, alone: best.value >= ALONE_AT };
    return { type: 'pass' };
}

// 「つよい」の宣言：切り札にしたときの組の点の平均で決める。ひとりのほうがよければ、ひとりで
function searchBidDecision(view, random, profile, upSuit, others, forced = false) {
    const n = profile.samples;
    const options = view.phase === 'bid1' ? [upSuit] : others;
    let best = null;
    options.forEach(suit => {
        const team = searchBid(view, suit, false, random, n, view.phase === 'bid1');
        const alone = searchBid(view, suit, true, random, n, view.phase === 'bid1');
        const useAlone = alone > team + profile.aloneBy;
        const value = useAlone ? alone : team;
        if (!best || value > best.value) best = { suit, value, alone: useAlone };
    });
    const threshold = view.phase === 'bid1' ? profile.orderAt : profile.callAt;
    if (!forced && best.value <= threshold) return { type: 'pass' };
    return view.phase === 'bid1' ? { type: 'order', alone: best.alone } : { type: 'call', suit: best.suit, alone: best.alone };
}

// ---- 捨てる ----

export function decideDiscard(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    const hand = view.hand;
    if (profile.random || (profile.blunder && random() < profile.blunder)) return hand[Math.floor(random() * hand.length)];
    if (profile.samples) return searchDiscard(view, random, profile.samples);
    return basicDiscard(hand, view.trump);
}

// ---- 出す ----

export function decidePlay(view, random, profile = PROFILES.normal) {
    const legal = view.legal;
    if (legal.length === 1) return legal[0];
    profile = resolve(profile, random);
    if (profile.random || (profile.blunder && random() < profile.blunder)) return legal[Math.floor(random() * legal.length)];
    if (profile.samples) return searchPlay(view, random, profile.samples);
    return basicPlay({ legal, trick: view.trick, trump: view.trump, seat: view.you, maker: view.maker });
}

// ヒント：人が操作する番に、CPU（読みのある設定）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
