/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - easy（やさしい）：ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ。役もでたらめに（半分は宣言しない）
 * - normal（ふつう）：役は一番点の高いものを宣言。札は、役の材料を手放さず、点札を取られないように出す（ときどき1割はでたらめ）
 * - strong（つよい）：山札があるあいだは、勝ったときの点札と、これから出せる役の期待で札を選ぶ。
 *   山札がなくなったら、相手の手札が全部わかるので最後まで読み切る（cpu-search.js）。ヒントにも使う
 */

import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { basicPlay, exactPlay, bestMeld } from './cpu-search.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 },
    normal: { blunder: 0.15, keep: 0.2 },
    strong: { strong: true },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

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
    if (game.phase === 'meld') return game.applyCommand(seat, { type: 'pass' });
    return game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
}

export function decide(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    if (view.phase === 'meld') return decideMeld(view, random, profile);
    return { type: 'play', card: decidePlay(view, random, profile) };
}

function decideMeld(view, random, profile) {
    const options = view.options;
    if (options.length === 0) return { type: 'pass' };
    if (profile.random) return random() < 0.5 ? { type: 'pass' } : { type: 'meld', kind: options[Math.floor(random() * options.length)].kind };
    return { type: 'meld', kind: bestMeld(options).kind };
}

export function decidePlay(view, random, profile = PROFILES.normal) {
    const legal = view.legal;
    if (legal.length === 1) return legal[0];
    if (profile.random || (profile.blunder && random() < profile.blunder)) return legal[Math.floor(random() * legal.length)];
    if (profile.strong) return exactPlay(view) ?? basicPlay(view, { keep: 0.6, chase: true });
    return basicPlay(view, { keep: profile.keep ?? 0.2 });
}

// ヒント：人が操作する番に、CPU（つよい）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
