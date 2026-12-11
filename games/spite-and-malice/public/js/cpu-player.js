/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札や引く山札の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 1回に決めるのは1手（組み上げの山へ出す・捨てて番を終える・パス）。画面は間を置いて、1手ずつ打たせる
 *
 * 手の選び方
 * - つよい：出す手を点数で比べる。個人の山札を出せるなら必ず出す。出せないときは、
 *   個人の山札の数に近づく積み方（札が出せる数まで1つずつ届くように）、捨て札の山の札を先に使って山を軽くする、
 *   Kは温存する、相手の個人の山札の一番上が出せる高さにしない（出せる高さの山があれば、先にふさぐ）。
 *   番を終える捨て札は、Kと、個人の山札の数に届く小さな札を捨てない。
 *   捨て先は、大きい札の上に小さい札を重ねる（あとで順に出せる）
 * - ふつう：個人の山札は必ず出す。手札と捨て札の山の札は、出せるものを少しの揺れつきで出す（Kは温存）。相手のことは見ない。
 *   捨てる札は、K以外から選び、捨て先は、大きい札の上か、空の山を選ぶ（半分は、でたらめ）
 * - やさしい：ほとんどでたらめ（出せる手と捨てる手から選ぶ）
 *
 * ヒントは、つよいの決め方で選ぶ（選んだ強さに左右されない）
 */

import { PILE_COUNT, isWild, valueOf } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { kind: 'normal' },
    strong: { kind: 'strong' },
    random: { kind: 'random' } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

// 今動かす CPU の席
export function cpuActors(game) {
    if (game.isOver() || game.turn === null) return [];
    return game.players[game.turn]?.isCPU ? [game.turn] : [];
}

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + 1) * 7919, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logs.length, events: false });
const pick = (list, random) => list[Math.floor(random() * list.length)];

// 重みの値（調整はここ）
export const WEIGHTS = {
    stock: 100000,      // 個人の山札を出す
    stockReady: 120,    // 出したあとに、個人の山札が出せる高さになる
    toward: 50,         // 個人の山札の数へ近づく
    hand: 10, discard: 40, emptyHand: 25, wildHand: -70, wildDiscard: -30,
    giveOpp: -8,        // 相手の個人の山札が出せる高さにしてしまう
    blockOpp: 80        // 相手の個人の山札が出せる高さの山を、ふさぐ
};

// ---- 出す手の点数 ----

function scorePlay(view, play, profile) {
    const me = view.players[view.you];
    const opp = view.players[1 - view.you];
    if (play.from === 'stock') return WEIGHTS.stock;
    const strong = profile.kind === 'strong';
    const length = view.builds[play.to].length;   // 出す前の高さ
    const after = length + 1;                     // 出したあとの高さ
    let score = play.from === 'hand' ? WEIGHTS.hand : WEIGHTS.discard;
    if (play.from === 'hand' && view.hand.length === 1) score += WEIGHTS.emptyHand;
    if (isWild(play.card)) score += play.from === 'hand' ? WEIGHTS.wildHand : WEIGHTS.wildDiscard;
    if (strong) {
        const mine = me.stockTop && !isWild(me.stockTop) ? valueOf(me.stockTop) : null;
        if (mine !== null) {
            if (after === mine - 1) score += WEIGHTS.stockReady;
            else if (after < mine - 1) score += WEIGHTS.toward;
        }
        const theirs = opp.stockTop && !isWild(opp.stockTop) ? valueOf(opp.stockTop) : null;
        if (theirs !== null) {
            if (after === theirs - 1) score += WEIGHTS.giveOpp;
            if (length === theirs - 1) score += WEIGHTS.blockOpp;
        }
        // 捨て札の山から出すと、その下の札が見える。続けて出せる札が出るなら少し足す
        if (play.from === 'discard') {
            const pile = me.discards[play.slot];
            const next = pile.length >= 2 ? pile.at(-2) : null;
            if (next && (isWild(next) || valueOf(next) === after + 1)) score += 12;
        }
    }
    return score;
}

// ---- 捨てる手の点数 ----

// 捨てる札の「惜しさ」（大きいほど捨てたくない）
function cardCost(view, card, strong) {
    if (isWild(card)) return 300;
    if (!strong) return 0;
    const me = view.players[view.you];
    const value = valueOf(card);
    let cost = 0;
    // 出せる高さに近いほど、すぐ使える
    const gap = Math.min(...view.builds.map(pile => value - (pile.length + 1)).filter(d => d >= 0), 99);
    if (gap < 99) cost += Math.max(0, 7 - gap) * 4;
    const mine = me.stockTop && !isWild(me.stockTop) ? valueOf(me.stockTop) : null;
    if (mine !== null && value < mine) cost += 18;
    return cost;
}

// 捨て先の山に置く札の、置きやすさ（大きいほどよい）。大きい札の上に、小さい札を重ねるのがよい
function placeBonus(view, card, pile, strong) {
    if (pile.length === 0) return strong ? 8 : 20;
    const top = pile.at(-1);
    if (isWild(top)) return -150;
    const t = valueOf(top);
    const v = isWild(card) ? 13 : valueOf(card);
    if (!strong) return t >= v ? 20 : -20;
    if (t === v + 1) return 40;
    if (t === v) return 18;
    if (t > v + 1) return 12 - (t - v);
    return -35 - (v - t) * 2;
}

function decideDiscard(view, random, profile) {
    const me = view.players[view.you];
    const strong = profile.kind === 'strong';
    const noise = strong ? 0 : 25;
    let best = null;
    [...new Set(view.hand)].forEach(card => {
        const cost = cardCost(view, card, strong);
        me.discards.forEach((pile, to) => {
            const score = placeBonus(view, card, pile, strong) - cost + random() * noise;
            if (!best || score > best.score) best = { score, command: { type: 'discard', card, to } };
        });
    });
    return best.command;
}

function decideRandom(view, random) {
    const canDiscard = view.hand.length > 0;
    const discard = () => ({ type: 'discard', card: pick(view.hand, random), to: Math.floor(random() * PILE_COUNT) });
    if (view.plays.length === 0) return canDiscard ? discard() : { type: 'pass' };
    if (canDiscard && random() < 0.35) return discard();
    if (!canDiscard && random() < 0.3) return { type: 'pass' };
    return toCommand(pick(view.plays, random));
}

const toCommand = (play) => ({ type: 'play', from: play.from, card: play.from === 'hand' ? play.card : null, slot: play.slot, to: play.to });

// ビューだけから、手番の席の次の1手を決める
export function decide(view, random, profile = PROFILES.normal) {
    const chosen = resolve(profile, random);
    if (chosen.kind === 'random') return decideRandom(view, random);
    const noise = chosen.kind === 'strong' ? 0 : 15;
    let best = null;
    view.plays.forEach(play => {
        const score = scorePlay(view, play, chosen) + (play.from === 'stock' ? 0 : random() * noise);
        if (!best || score > best.score) best = { score, play };
    });
    if (best && best.score > 0) return toCommand(best.play);
    if (view.hand.length === 0) return { type: 'pass' };
    return decideDiscard(view, random, chosen);
}

// ---- 入口 ----

// seat の CPU の手
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(viewOf(game, seat), cpuRandom(game, seat), profile);
}

// seat の CPU に1手打たせる。手番でなければ何もしない
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || seat !== game.turn) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    // 決められなかったときは、必ず通る手を打つ
    const hand = game.players[seat].hand;
    if (hand.length > 0) return game.applyCommand(seat, { type: 'discard', card: hand[0], to: 0 });
    return game.applyCommand(seat, { type: 'pass' });
}

// ヒント：自分の番に、CPU（つよいの決め方）が選ぶ手を返す。その席から見えることだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
