/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う
 * - easy（やさしい）：ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）：宣言は、長いスートと点の合計の目安で決める。出すのは基本の出し方で、ときどきでたらめ
 * - strong（つよい）：見えていない手札を配り直して最後まで試し（cpu-search.js）、点の平均がよい宣言と札を選ぶ。ヒントにも使う
 */

import { TRUMPS, LEVEL_IDS, SUITS, suitOf } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { basicPlay, searchPlay, searchContract } from './cpu-search.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 },
    normal: { blunder: 0.12 },
    strong: { samples: 24, contractSamples: 40 },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const pickAny = (list, random) => list[Math.floor(random() * list.length)];

// 目安の宣言：合わせて8枚以上のスート（♠♥を先に）、なければ切り札なし。点の合計が足りればゲーム
export function basicContract(view) {
    const cards = [...view.hand, ...view.dummyHand];
    const count = (suit) => cards.filter(c => suitOf(c) === suit).length;
    const fit = SUITS.filter(s => count(s) >= 8).sort((a, b) => (count(b) - count(a)) || SUITS.indexOf(a) - SUITS.indexOf(b));
    const trump = fit.find(s => s === 'S' || s === 'H') ?? (view.points[view.declarer] + view.points[view.dummy] >= 26 ? 'N' : fit[0] ?? 'N');
    const total = view.points[view.declarer] + view.points[view.dummy];
    return { trump, level: total >= (trump === 'D' || trump === 'C' ? 29 : 26) ? 'game' : 'part' };
}

export function decide(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    if (view.phase === 'contract') {
        if (profile.random) return { type: 'contract', trump: pickAny(TRUMPS, random), level: pickAny(LEVEL_IDS, random) };
        const chosen = profile.contractSamples ? searchContract(view, random, profile.contractSamples) : basicContract(view);
        return { type: 'contract', ...chosen };
    }
    const legal = view.legal;
    if (legal.length === 1) return { type: 'play', card: legal[0] };
    if (profile.random || (profile.blunder && random() < profile.blunder)) return { type: 'play', card: pickAny(legal, random) };
    if (profile.samples) return { type: 'play', card: searchPlay(view, random, profile.samples) };
    return { type: 'play', card: basicPlay({ legal, trick: view.trick, trump: view.contract.trump, seat: view.turn }) };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    return decide(view, cpuRandom(game, seat), profile);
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
    return game.applyCommand(seat, game.phase === 'contract'
        ? { type: 'contract', trump: 'N', level: 'part' }
        : { type: 'play', card: game.legalFor(seat)[0] });
}

// ヒント：人が操作する番に、読みのある CPU が選ぶ手を返す。状態は変えない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
