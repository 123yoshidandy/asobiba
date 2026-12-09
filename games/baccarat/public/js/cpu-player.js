/**
 * CPU の賭けを決める（DOM に依存しない）
 * バカラは、賭ける先と額を選ぶだけのゲーム（引く・引かないの選択はない）。見るのは、その席のビューだけ
 * - ゲームの乱数は使わない。賭けの揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - やさしい（easy）：でたらめに賭ける。賭け先も額も、くじ引きで決める（タイやペアにも賭ける）
 * - ふつう（normal）：いつもバンカーに賭ける（コミッションを引いても、バンカーは期待値がわずかに高い）。
 *   ただし、負けると取り返そうとして、連敗のたびに賭け額を上げる
 * - つよい（strong）：期待値がいちばん高いほうに賭ける（ノーコミッションならプレイヤー）。賭け額は一定で、負けが続いても上げない。
 *   勝っているときは、残りのラウンドで負け切っても初期チップを割らない額まで落として、逃げ切る（ヒントの賭け先も、同じ）
 *   どの賭け先も、長い目では少し損をする。強さの差は、賭けた額（損の大きさ）と、勝って終われるかに出る
 */

import { MIN_BET, MAX_BET, SPOTS, betsTotal, emptyBets } from './game.js';
import { bestSide } from './odds.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';

export const PROFILES = {
    easy: { style: 'random' },
    normal: { style: 'chase' },
    strong: { style: 'steady' }
};

// 賭け額の基準
export const BASE_BET = 50;
const CHASE_STEP = 50;      // 連敗のたびに足す額（ふつう）
const CHASE_MAX = 250;      // ふつうの賭け額の上限
const RANDOM_BETS = [10, 20, 30, 50, 100];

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

// 賭けを、決まりの範囲に収める（1つの賭け先の上限・合計が手持ちまで。足りなければ、あとの賭け先から削る）
function fit(bets, range) {
    const result = emptyBets();
    let left = range.max;
    for (const spot of SPOTS) {
        const amount = Math.min(bets[spot] ?? 0, range.spotMax, left);
        result[spot] = amount;
        left -= amount;
    }
    if (betsTotal(result) < range.min) {
        const spot = SPOTS.find(s => result[s] > 0) ?? 'player';
        result[spot] += range.min - betsTotal(result);
    }
    return result;
}

// 勝っているとき、残りのラウンドで負け切っても初期チップを割らない額（なければ 0）
export function safeBet(chips, startChips, roundsLeft) {
    const lead = chips - startChips;
    return lead > 0 ? Math.ceil(lead / Math.max(1, roundsLeft)) - 1 : 0;
}

// 賭け先と額。me：自分の席、view：ビュー、random：乱数
function chooseBets(profile, view, range, random) {
    const me = view.players[view.you];
    const bets = emptyBets();
    if (profile.style === 'random') {
        const main = ['player', 'banker', 'tie'][Math.floor(random() * 3)];
        bets[main] = RANDOM_BETS[Math.floor(random() * RANDOM_BETS.length)];
        if (random() < 0.3) bets[random() < 0.5 ? 'playerPair' : 'bankerPair'] = RANDOM_BETS[Math.floor(random() * 3)];
    } else if (profile.style === 'chase') {
        bets.banker = Math.min(CHASE_MAX, BASE_BET + CHASE_STEP * me.lossStreak);
    } else {
        const roundsLeft = view.rules.rounds - view.round + 1;
        const safe = safeBet(me.chips, view.rules.startChips, roundsLeft);
        bets[bestSide(view.rules)] = safe > 0 ? Math.min(BASE_BET, Math.max(MIN_BET, safe)) : BASE_BET;
    }
    return fit(bets, range);
}

export function decide(view, random, profile = PROFILES.normal) {
    const { legal } = view;
    if (view.you === null || view.phase === 'end') return null;
    if (legal.bet) return { type: 'bet', bets: chooseBets(profile, view, legal.bet, random) };
    if (legal.next) return { type: 'next' };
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
    if (legal.bet) return game.applyCommand(seat, { type: 'bet', bets: { player: legal.bet.min } }, t);
    return game.applyCommand(seat, { type: 'next' }, t);
}

// ---- ヒント ----

// ベットのおすすめ額：手持ちの5%ほど（10 きざみ）。どの賭け先も長い目では損なので、額は控えめに
export function hintBet(range, chips) {
    const guess = Math.round(chips * 0.05 / 10) * 10;
    return Math.max(range.min, Math.min(range.spotMax, Math.min(MAX_BET, guess)));
}

// 期待値がいちばん高い賭け先に、控えめな額（見えている情報だけから決める。オンライン対戦でも使える）
export function suggestFromView(view) {
    if (view.you === null || view.phase === 'end') return null;
    const { legal } = view;
    const me = view.players[view.you];
    if (legal.bet) return { type: 'bet', bets: { ...emptyBets(), [bestSide(view.rules)]: hintBet(legal.bet, me.chips) } };
    if (legal.next) return { type: 'next' };
    return null;
}

export function suggest(game, seat) {
    if (!game.needsAction(seat)) return null;
    return suggestFromView(createGameView(game, seat, { since: game.logs.length, events: false }));
}
