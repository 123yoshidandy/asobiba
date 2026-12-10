/**
 * CPU の手を決める（DOM に依存しない）。交代制で、人が足りない席を動かす（1人用に CPU はいない）
 * - 見るのは、その席のビューだけ（山札の並びはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 選ぶのは、ハイかローかだけ
 * - つよい：残りの札を数える。場の札より高い札と低い札の残りの枚数を比べて、多いほうを選ぶ（同じ強さの札は引き分けなので数えない）
 * - ふつう：数えない。場の札の数字だけで決める（7 以下ならハイ、9 以上ならロー、8 は気分）。ときどき（2割）、勘で逆を選ぶ
 * - やさしい：ほとんどでたらめ（15% だけ、ふつうの決め方）
 * ヒント（suggest）は、つよいの選び方。選んだ強さには左右されない
 */

import { strengthOf, oddsOf, RANKS } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';

export const PROFILES = {
    easy: { sensible: 0.15 },   // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { rule: 'normal', slip: 0.2 },
    strong: { rule: 'strong' },
    random: { random: true }    // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export function normalizeLevel(id) {
    if (id === 'easy' || id === 'practice' || id === 'novice' || id === '見習い') return 'easy';
    if (id === 'strong' || id === 'hard' || id === 'expert' || id === 'master') return 'strong';
    return 'normal';
}

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

// 今動かす CPU の席：今の番が CPU のとき、その席
export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

function cpuRandom(game, seat, salt = 0) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + salt * 7919), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const viewOf = (game, seat) => createGameView(game, seat, { since: game.logs.length });
const flip = (choice) => (choice === 'high' ? 'low' : 'high');

// 残りの札を数えて、多いほうを選ぶ（同じなら、場の札の数字の真ん中より上か下かで決める）
export function countingChoice(view, random) {
    const { high, low } = oddsOf(view.remaining, view.field);
    if (high !== low) return high > low ? 'high' : 'low';
    return random() < 0.5 ? 'high' : 'low';
}

// 数えずに、場の札の数字だけで選ぶ
export function ruleOfThumb(view, random) {
    const s = strengthOf(view.field);
    const middle = (RANKS.length - 1) / 2;   // 8 が真ん中
    if (s === middle) return random() < 0.5 ? 'high' : 'low';
    return s < middle ? 'high' : 'low';
}

export function decideGuess(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    if (profile.random) return random() < 0.5 ? 'high' : 'low';
    if (profile.rule === 'strong') return countingChoice(view, random);
    const choice = ruleOfThumb(view, random);
    return random() < profile.slip ? flip(choice) : choice;
}

// ---- 入口 ----

// seat の CPU が打つ手
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return { type: 'guess', choice: decideGuess(viewOf(game, seat), cpuRandom(game, seat), profile) };
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手（ハイ）を試す（必ず前に進める）
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || !game.players[seat] || game.turn !== seat) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    return Boolean((command && game.applyCommand(seat, command)) || game.applyCommand(seat, { type: 'guess', choice: 'high' }));
}

// ヒント：今の番の人に、残りの札から有利なほう（ハイかロー）を返す。その席から見て知りえたことだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
