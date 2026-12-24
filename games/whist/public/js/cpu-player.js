/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - easy（やさしい）：ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）：基本の戦略。始めるときは、エース（長いスートから）か、長いスートの低い札。ついていくときは、
 *   味方が勝っていれば一番低い札、そうでなければ勝てる一番低い札、勝てなければ一番低い札。ときどき（1割）でたらめな札を出す
 * - strong（つよい）：出た札の記憶と、親の表向きの札を使って、見えていない札を配り直して最後まで試し（cpu-search.js）、
 *   組の得点の平均がよい手を選ぶ。ヒントにも使う
 */

import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { basicPlay, searchPlay } from './cpu-search.js';
import { basicDraw, strongDraw, solvePlay } from './german-cpu.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { blunder: 0.1 },
    strong: { samples: 28 },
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
    return game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
}

// ---- 出す ----

export function decidePlay(view, random, profile = PROFILES.normal) {
    const legal = view.legal;
    if (legal.length === 1) return legal[0];
    profile = resolve(profile, random);
    if (profile.random || (profile.blunder && random() < profile.blunder)) return legal[Math.floor(random() * legal.length)];
    if (view.variant === 'german') {
        if (view.stage === 1) return profile.samples ? strongDraw(view) : basicDraw(view);
        const solved = profile.samples ? solvePlay(view) : null;
        if (solved) return solved;
    } else if (profile.samples) {
        return searchPlay(view, random, profile.samples);
    }
    return basicPlay({ legal, trick: view.trick, trump: view.trump, seat: view.you });
}

// ヒント：人が操作する番に、CPU（読みのある設定）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
