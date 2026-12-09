/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（シューの中身はのぞかない。のぞけるのは、見えている札だけ）
 * - ゲームの乱数は使わない。ベットの揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - やさしい（easy）：17 になるまでヒットするだけ（ディーラーと同じ）。ダブル・スプリットはしない。ベットは、額をでたらめに選ぶ
 * - ふつう（normal）：基本戦略の簡易版。ダブルは 11 だけ、スプリットは A と 8 だけ。ソフトは 18 からスタンド。ベットは 50 で一定
 * - つよい（strong）：基本戦略表（ハード・ソフト・ペア。ダブルもスプリットも）どおりに選ぶ（ヒントにも使う）。ベットは 50 で一定
 *   基本戦略は、見せ札と自分の手から、長い目で見て損の少ない手を決めた表。ベットの額を変えても有利にはならないので、額は一定
 */

import { cardValue, handValue, MAX_BET } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';

export const PROFILES = {
    easy: { strategy: 'dealer', bets: [10, 20, 30, 50, 100] },
    normal: { strategy: 'simple' },
    strong: { strategy: 'basic' },
    random: { random: true }  // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// CPU のベット（やさしい以外は一定）
export const CPU_BET = 50;

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export function normalizeLevel(id) {
    if (id === 'easy' || id === 'practice' || id === 'novice') return 'easy';
    if (id === 'strong' || id === 'hard' || id === 'expert' || id === 'master') return 'strong';
    return 'normal';
}

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(seed, moves, seat) {
    let h = (seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ moves, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// ---- 基本戦略 ----
// 見せ札 up（2〜11。A は 11）と、自分の手から選ぶ。ダブルできないときは、ヒット（ソフト18は、スタンド）にする

const upValue = (card) => cardValue(card);

// ペアを分けるか（p：ペアの数え方。A は 11、10・J・Q・K は 10）
function shouldSplit(p, d) {
    switch (p) {
    case 11: case 8: return true;
    case 9: return (d >= 2 && d <= 6) || d === 8 || d === 9;
    case 7: return d <= 7;
    case 6: return d <= 6;
    case 4: return d === 5 || d === 6;
    case 3: case 2: return d <= 7;
    default: return false; // 10・5
    }
}

function softPlay(total, d, canDouble) {
    if (total >= 19) return 'stand';
    const dbl = (low, high) => (d >= low && d <= high && canDouble ? 'double' : null);
    if (total === 18) return dbl(3, 6) ?? (d <= 8 ? 'stand' : 'hit');
    if (total === 17) return dbl(3, 6) ?? 'hit';
    if (total === 15 || total === 16) return dbl(4, 6) ?? 'hit';
    return dbl(5, 6) ?? 'hit';
}

function hardPlay(total, d, canDouble, soft17) {
    if (total >= 17) return 'stand';
    if (total >= 13) return d <= 6 ? 'stand' : 'hit';
    if (total === 12) return d >= 4 && d <= 6 ? 'stand' : 'hit';
    if (total === 11) return canDouble && (d <= 10 || soft17 === 'hit') ? 'double' : 'hit';
    if (total === 10) return canDouble && d <= 9 ? 'double' : 'hit';
    if (total === 9) return canDouble && d >= 3 && d <= 6 ? 'double' : 'hit';
    return 'hit';
}

// 基本戦略表。cards：手の札、up：ディーラーの見せ札、canDouble・canSplit：今できるか
export function basicStrategy({ cards, up, canDouble = false, canSplit = false, soft17 = 'stand' }) {
    const d = upValue(up);
    const { total, soft } = handValue(cards);
    if (canSplit && cards.length === 2 && cardValue(cards[0]) === cardValue(cards[1]) && shouldSplit(cardValue(cards[0]), d)) return 'split';
    return soft ? softPlay(total, d, canDouble) : hardPlay(total, d, canDouble, soft17);
}

// 簡易版：ダブルは 11 だけ、スプリットは A と 8 だけ。12〜16 は見せ札が 2〜6 ならスタンド、ソフトは 18 からスタンド
export function simpleStrategy({ cards, up, canDouble = false, canSplit = false }) {
    const d = upValue(up);
    const { total, soft } = handValue(cards);
    if (canSplit && cards.length === 2 && cards[0][0] === cards[1][0] && (cards[0][0] === 'A' || cards[0][0] === '8')) return 'split';
    if (!soft && total === 11 && canDouble) return 'double';
    if (soft) return total >= 18 ? 'stand' : 'hit';
    if (total >= 17) return 'stand';
    if (total >= 12) return d <= 6 ? 'stand' : 'hit';
    return 'hit';
}

// やさしい：ディーラーと同じ（ソフトも含めて 17 以上でスタンド）
export function dealerStrategy({ cards }) {
    return handValue(cards).total >= 17 ? 'stand' : 'hit';
}

const STRATEGIES = { basic: basicStrategy, simple: simpleStrategy, dealer: dealerStrategy };

// ---- ビューから決める ----

// ベットの額（legal.bet の範囲に収める）
function chooseBet(profile, me, range, random) {
    let amount;
    if (profile.random) amount = range.min + Math.floor(random() * (range.max - range.min + 1));
    else if (profile.bets) amount = profile.bets[Math.floor(random() * profile.bets.length)];
    else amount = CPU_BET;
    return Math.max(range.min, Math.min(range.max, amount));
}

function randomAction(legal, random) {
    const options = ['hit', 'stand', ...(legal.double ? ['double'] : []), ...(legal.split ? ['split'] : [])];
    return options[Math.floor(random() * options.length)];
}

// 今いちばん上の手を、戦略で選ぶ
function playCommand(view, strategy, random) {
    const { legal } = view;
    const me = view.players[view.you];
    const hand = me.hands.find(h => !h.done);
    if (!hand) return null;
    const action = random
        ? randomAction(legal, random)
        : STRATEGIES[strategy]({ cards: hand.cards, up: view.dealer.cards[0], canDouble: legal.double, canSplit: legal.split, soft17: view.rules.soft17 });
    return { type: action };
}

export function decide(view, random, profile = PROFILES.normal) {
    const { legal } = view;
    if (view.you === null || view.phase === 'end') return null;
    const me = view.players[view.you];
    if (legal.bet) return { type: 'bet', amount: chooseBet(profile, me, legal.bet, random) };
    if (legal.next) return { type: 'next' };
    if (legal.hit) return playCommand(view, profile.strategy, profile.random ? random : null);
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
    if (legal.bet) return game.applyCommand(seat, { type: 'bet', amount: legal.bet.min }, t);
    if (legal.next) return game.applyCommand(seat, { type: 'next' }, t);
    return game.applyCommand(seat, { type: 'stand' }, t);
}

// ---- ヒント ----

// ベットのおすすめ：手持ちの5%ほど（10 きざみ）。基本戦略では、額を変えても有利にはならない
export function hintBet(range, chips) {
    const guess = Math.round(chips * 0.05 / 10) * 10;
    return Math.max(range.min, Math.min(range.max, Math.min(MAX_BET, guess)));
}

// 基本戦略ではこの手（見えている札だけから決める。オンライン対戦でも使える）
export function suggestFromView(view) {
    if (view.you === null || view.phase === 'end') return null;
    const { legal } = view;
    const me = view.players[view.you];
    if (legal.bet) return { type: 'bet', amount: hintBet(legal.bet, me.chips) };
    if (legal.next) return { type: 'next' };
    if (legal.hit) return playCommand(view, 'basic', null);
    return null;
}

export function suggest(game, seat) {
    if (!game.needsAction(seat)) return null;
    return suggestFromView(createGameView(game, seat, { since: game.logs.length, events: false }));
}
