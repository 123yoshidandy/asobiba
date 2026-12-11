/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（相手の手札と山札の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - easy（やさしい）：ほとんどでたらめに出し（札・メルド）、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）：基本の戦略。切り札の7は真っ先に出し、メルドは一番点の高いものを宣言する。
 *   取る値打ちのある札（ブリスク）やメルドのあてがあるときに安い札で取り、そうでなければメルドの種にならない札を捨てる。ときどき（8%）でたらめな札を出す
 * - strong（つよい）：見えていない札（相手の手札と山札）を、見えている情報（出た札・場のメルド・引いた切り札）に合うように
 *   配り直して、候補の手ごとに先まで試し（cpu-search.js）、点の差の平均がよい手を選ぶ。ヒントにも使う
 */

import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { basicCommand, searchCommand } from './cpu-search.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { blunder: 0.08 },
    strong: { samples: 14 },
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

// 完全にでたらめ：札は出せる札から。メルドは、できるときに 70% で宣言する
function randomCommand(view, random) {
    if (view.phase === 'meld') {
        if (view.meld.length === 0 || random() < 0.3) return { type: 'skip' };
        return { type: 'meld', id: view.meld[Math.floor(random() * view.meld.length)].id };
    }
    return { type: 'play', card: view.legal[Math.floor(random() * view.legal.length)] };
}

export function decide(view, random, profile = PROFILES.normal) {
    if (view.phase !== 'meld' && view.legal.length === 0) return null;
    profile = resolve(profile, random);
    if (profile.random) return randomCommand(view, random);
    if (profile.samples) return searchCommand(view, random, profile.samples);
    if (profile.blunder && view.phase !== 'meld' && random() < profile.blunder) {
        const card = view.legal[Math.floor(random() * view.legal.length)];
        return { type: 'play', card };
    }
    return basicCommand(view);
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
    const card = game.legalFor(seat)[0];
    return card === undefined ? game.applyCommand(seat, { type: 'skip' }) : game.applyCommand(seat, { type: 'play', card });
}

// ヒント：人が操作する番に、CPU（読みのある設定）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
