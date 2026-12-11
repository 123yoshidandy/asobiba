/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの席の札・ディーラーの札・山札はのぞかない。見えるのは自分の3枚と、みんなのチップ・ベット）
 * - ゲームの乱数は使わない。迷いには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 決めることは2つ：ベットの額（アンティとペアプラス）と、3枚を見たあとの「プレイかフォールド」の閾値
 * - やさしい（easy）：プレイかフォールドは、ほぼコイン投げ（10 回に 2 回だけ Q-6-4 の基本戦略）。ベットの額も、でたらめ
 * - ふつう（normal）：K ハイ以上（ペアか、いちばん強い札が K か A）ならプレイ、Q ハイはフォールド。アンティは 50 で一定。ペアプラスはしない
 * - つよい（strong）：基本戦略（Q-6-4 以上ならプレイ）。アンティは、チップの差と残りのラウンドから、勝つ見込みが高い額を選ぶ
 *   （先に出ていれば小さく、遅れていれば大きく。席が1つだけなら、初めのチップを目標にする）。ペアプラスはしない（期待値が低いため）
 *   ヒントも、この基本戦略（選んだ強さに左右されない）
 */

import { MIN_ANTE, MAX_ANTE, playsByQ64, evaluate, CATEGORY } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { play: 'coin', bets: [10, 20, 30, 50, 100], pairPlusChance: 0.4 },
    normal: { play: 'king', ante: 50 },
    strong: { play: 'q64', ante: 'adaptive' },
    random: { random: true }  // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(seed, moves, seat) {
    let h = (seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ moves, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// ---- プレイかフォールドか ----

// K ハイ以上：ペアか、いちばん強い札が K・A
export function playsByKing(cards) {
    const { category, kickers } = evaluate(cards);
    return category >= CATEGORY.PAIR || kickers[0] >= 13;
}

// 基本戦略（Q-6-4 以上）。ヒントと、つよいが使う
export const basicStrategy = (cards) => playsByQ64(cards);

const PLAY_RULES = {
    q64: (cards) => playsByQ64(cards),
    king: (cards) => playsByKing(cards)
};

// cards を見て、プレイするか。profile.play が 'coin' なら、ほぼコイン投げ
export function shouldPlay(profile, cards, random) {
    if (profile.random) return random() < 0.5;
    if (profile.play === 'coin') return random() < 0.2 ? playsByQ64(cards) : random() < 0.5;
    return PLAY_RULES[profile.play](cards);
}

// ---- ベット ----

const roundTo = (value, step) => Math.round(value / step) * step;

// 正規分布の上側確率（Abramowitz-Stegun の近似）
function upperTail(z) {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    const tail = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * poly;
    return z >= 0 ? tail : 1 - tail;
}

// 1ラウンドの増減のばらつき（アンティに対する倍率。プレイすると、アンティとプレイの2つが動く）と、長い目での損（アンティに対する割合）
const SPREAD = 1.6;
const EDGE_LOSS = 0.04;
const RIVAL_SPREAD = 80;      // ほかの席は、アンティ 50 で続けるとみなす

// アンティを、勝つ見込み（最後に、目標のチップを上回る確率）がいちばん高い額にする
// 目標：ほかの席でいちばん多いチップ。席が1つだけなら、初めのチップ
export function adaptiveAnte(view, range) {
    const me = view.players[view.you];
    const rivals = view.players.filter(p => p.id !== view.you);
    const alone = rivals.length === 0;
    const target = alone ? view.rules.startChips : Math.max(...rivals.map(p => p.chips));
    const left = Math.max(1, view.rules.rounds - view.round + 1);
    const deficit = target - me.chips;  // 正なら、遅れている
    let best = range.min;
    let bestChance = -1;
    for (let ante = range.min; ante <= range.max; ante += 10) {
        const sd = Math.sqrt(left * ((SPREAD * ante) ** 2 + (alone ? 0 : RIVAL_SPREAD ** 2)));
        const chance = upperTail((deficit + EDGE_LOSS * ante * left) / sd);
        // 同じ見込みなら、小さいほうを選ぶ（大きいほうがわずかでも見込みが高いときだけ上げる）
        if (chance > bestChance * (1 + 1e-9)) {
            best = ante;
            bestChance = chance;
        }
    }
    return best;
}

function chooseBet(profile, view, range, random) {
    const me = view.players[view.you];
    let ante;
    let pairPlus = 0;
    if (profile.random) {
        ante = range.min + Math.floor(random() * (range.max - range.min + 1));
    } else if (profile.bets) {
        ante = profile.bets[Math.floor(random() * profile.bets.length)];
    } else if (profile.ante === 'adaptive') {
        ante = adaptiveAnte(view, range);
    } else {
        ante = profile.ante;
    }
    ante = Math.max(range.min, Math.min(range.max, ante));
    if (profile.random || (profile.pairPlusChance && random() < profile.pairPlusChance)) {
        const max = Math.min(100, me.chips - ante * 2);
        if (max >= MIN_ANTE) pairPlus = MIN_ANTE * (1 + Math.floor(random() * Math.floor(max / MIN_ANTE)));
    }
    return { type: 'bet', ante, pairPlus };
}

export function decide(view, random, profile = PROFILES.normal) {
    const { legal } = view;
    if (view.you === null || view.phase === 'end') return null;
    const me = view.players[view.you];
    if (legal.bet) return chooseBet(profile, view, legal.bet, random);
    if (legal.next) return { type: 'next' };
    if (legal.play) return { type: shouldPlay(profile, me.hand.cards, random) ? 'play' : 'fold' };
    return null;
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logs.length, events: false });
    return decide(view, cpuRandom(game.options.seed, game.commands.length, seat), profile);
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile, t) {
    if (!game.needsAction(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command, t)) return true;
    const legal = game.legalFor(seat);
    if (legal.bet) return game.applyCommand(seat, { type: 'bet', ante: legal.bet.min, pairPlus: 0 }, t);
    if (legal.next) return game.applyCommand(seat, { type: 'next' }, t);
    return game.applyCommand(seat, { type: 'fold' }, t);
}

// ---- ヒント ----

// ベットのおすすめ：手持ちの5%ほど（10 きざみ）。ペアプラスは見送り。ベットの額で有利にはならない
export function hintAnte(range, chips) {
    const guess = roundTo(chips * 0.05, 10);
    return Math.max(range.min, Math.min(range.max, Math.min(MAX_ANTE, guess)));
}

// 基本戦略ではこの手（見えている札だけから決める。オンライン対戦でも使える）
export function suggestFromView(view) {
    if (view.you === null || view.phase === 'end') return null;
    const { legal } = view;
    const me = view.players[view.you];
    if (legal.bet) return { type: 'bet', ante: hintAnte(legal.bet, me.chips), pairPlus: 0 };
    if (legal.next) return { type: 'next' };
    if (legal.play) return { type: basicStrategy(me.hand.cards) ? 'play' : 'fold' };
    return null;
}

export function suggest(game, seat) {
    if (!game.needsAction(seat)) return null;
    return suggestFromView(createGameView(game, seat, { since: game.logs.length, events: false }));
}

