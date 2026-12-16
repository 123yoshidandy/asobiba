/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - easy（やさしい）：ほとんどでたらめに選び（宣言も、出す札も）、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）：宣言は手札の強さの点数で決める（切り札になる J・9・A・枚数、ほかのスートの A、ベロット。表向きの札も加える）。
 *   出し方は基本の戦略：始めるときは、取った組なら強い切り札（J・9）、そうでなければ A から。ついていくときは、味方が取りそうなら
 *   点の高い札を乗せ、相手が取りそうなら勝てる一番弱い札、勝てなければ点の低い札。ときどき（1割）でたらめな札を出す
 * - strong（つよい）：見えていない札を、出た札・ついてこなかった人のスート・表向きの札を取った人・ベロットに合うように配り直して
 *   最後まで試し（cpu-search.js）、組の得点の差の平均がよい手を選ぶ。宣言も、取ったあとの結果の平均で決める。ヒントにも使う
 */

import { suitOf, SUITS, isTrump } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { basicPlay, searchPlay, searchTake } from './cpu-search.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { bidNoise: 0.5, blunder: 0.1 },
    strong: { samples: 24, takeAt: 8, callAt: 12 },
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
    const view = createGameView(game, seat, { since: game.logs.length, events: false });
    const random = cpuRandom(game, seat);
    if (view.phase === 'bid1' || view.phase === 'bid2') return decideBid(view, random, profile);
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
    if (game.phase === 'bid1' || game.phase === 'bid2') return game.applyCommand(seat, { type: 'pass' });
    return game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
}

// ---- 宣言 ----

const TRUMP_WEIGHT = { J: 3, 9: 2.2, A: 1.1, T: 0.9, K: 0.6, Q: 0.5, 8: 0.25, 7: 0.2 };

// 切り札を trump にしたときの手札（表向きの札を加えた分）の強さの目安
export function handValue(hand, trump) {
    let value = 0;
    let trumps = 0;
    hand.forEach(card => {
        if (isTrump(card, trump)) {
            trumps++;
            value += TRUMP_WEIGHT[card[0]];
        } else if (card[0] === 'A') {
            value += 1;
        } else if (card[0] === 'T' && hand.includes(`A${suitOf(card)}`)) {
            value += 0.3;
        }
    });
    if (trumps >= 3) value += (trumps - 2) * 0.6;
    if (hand.includes(`K${trump}`) && hand.includes(`Q${trump}`)) value += 0.8;
    return value;
}

const TAKE_AT = 6.2;   // 1周目：この点数以上なら取る
const CALL_AT = 6.6;   // 2周目

export function decideBid(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    const upSuit = suitOf(view.upcard);
    const others = SUITS.filter(s => s !== upSuit);
    if (profile.random) {
        if (view.phase === 'bid1') return random() < 0.25 ? { type: 'take' } : { type: 'pass' };
        return random() < 0.3 ? { type: 'call', suit: others[Math.floor(random() * others.length)] } : { type: 'pass' };
    }
    if (profile.samples) return searchBidDecision(view, random, profile, upSuit, others);
    const noise = () => (random() * 2 - 1) * profile.bidNoise;
    const mine = [...view.hand, view.upcard];
    if (view.phase === 'bid1') {
        return handValue(mine, upSuit) + noise() >= TAKE_AT ? { type: 'take' } : { type: 'pass' };
    }
    const best = others.map(suit => ({ suit, value: handValue(mine, suit) + noise() })).sort((a, b) => b.value - a.value)[0];
    return best.value >= CALL_AT ? { type: 'call', suit: best.suit } : { type: 'pass' };
}

// 「つよい」の宣言：切り札にして取ったときの、組の得点の差の平均で決める
function searchBidDecision(view, random, profile, upSuit, others) {
    const options = view.phase === 'bid1' ? [upSuit] : others;
    let best = null;
    options.forEach(suit => {
        const value = searchTake(view, suit, random, profile.samples);
        if (!best || value > best.value) best = { suit, value };
    });
    const threshold = view.phase === 'bid1' ? profile.takeAt : profile.callAt;
    if (best.value <= threshold) return { type: 'pass' };
    return view.phase === 'bid1' ? { type: 'take' } : { type: 'call', suit: best.suit };
}

// ---- 出す ----

export function decidePlay(view, random, profile = PROFILES.normal) {
    const legal = view.legal;
    if (legal.length === 1) return legal[0];
    profile = resolve(profile, random);
    if (profile.random || (profile.blunder && random() < profile.blunder)) return legal[Math.floor(random() * legal.length)];
    if (profile.samples) return searchPlay(view, random, profile.samples);
    return basicPlay({ legal, trick: view.trick, trump: view.trump, seat: view.you, taker: view.taker });
}

// ヒント：人が操作する番に、CPU（読みのある設定）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
