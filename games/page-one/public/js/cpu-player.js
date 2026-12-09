/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札は のぞかない。このラウンドで場に出た札は全員が見ているので、数えてよい）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 出す札：
 *   - 親のとき：ほかの人がそのスートを持っていなさそうな（まだ見ていない札が少ない）スートで、手札の一番高い札から出す。
 *     高い札から出すのは、場を取って親を続けるためと、残った手札の点を減らすため
 *   - 親でないとき：出せる札のうち、ジョーカー以外の一番高い札。場を取って、次の親になる
 *   - ジョーカーは、ほかに出せる札がないときと、手札が2枚以下のときに出す（持ったまま残ると15点なので）
 * - 宣言：残りが1枚か0枚になるときに、「ページワン」「ストップ」を宣言する。忘れることがある（やさしい 約4割・ふつう 25%・つよい 0%）
 * - easy（やさしい）は、ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）は、上の決め方のうち、親のときのスートの選び方を「手札が多いスート」だけにし、ときどきの誤り（2割）を混ぜる
 * - strong（つよい）は、誤りがなく、スートを数えて選ぶ（ヒントにも使う）
 */

import { suitOf, rankOf, isJoker, SUITS, RANKS } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { count: false, blunder: 0.2, forget: 0.25 },
    strong: { count: true, blunder: 0, forget: 0 },
    random: { random: true, forget: 0.4 } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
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
    if (view.mustDraw) return { type: 'draw' };
    const random = cpuRandom(game, seat);
    const resolved = resolve(profile, random);
    const card = decidePlay(view, random, resolved);
    // 残りが1枚か0枚になるときは宣言する。忘れることがある
    const remain = view.hand.length - 1;
    const declare = remain <= 1 && random() >= resolved.forget;
    return { type: 'play', card, declare };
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
    if (game.mustDraw(seat)) return game.applyCommand(seat, { type: 'draw' });
    return game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0], declare: true });
}

// ---- 出す ----

const highest = (cards) => cards.reduce((a, b) => (rankOf(b) > rankOf(a) ? b : a));

// まだ見ていない（自分の手札にも、場に出た札にもない）、そのスートの札の数
function unseenCount(view, suit) {
    const seen = new Set([...view.hand, ...view.played]);
    return RANKS.filter(r => !seen.has(r + suit)).length;
}

export function decidePlay(view, random, profile = PROFILES.normal) {
    const legal = view.legal;
    if (legal.length === 1) return legal[0];
    if (profile.random || random() < profile.blunder) return legal[Math.floor(random() * legal.length)];
    const hasJoker = legal.some(isJoker);
    const normal = legal.filter(c => !isJoker(c));
    // ジョーカーは、手札が2枚以下なら出す（残ると15点）。それ以外は取っておく
    if (hasJoker && (normal.length === 0 || view.hand.length <= 2)) return 'JK';
    // 親でないとき：一番高い札で場を取る
    if (view.trick.length > 0) return highest(normal);
    // 親のとき：スートを選んで、そのスートの一番高い札から出す
    const hand = view.hand.filter(c => !isJoker(c));
    const score = (suit) => {
        const mine = hand.filter(c => suitOf(c) === suit).length;
        // つよい：手札が多いスートを優先しながら、ほかの人が持っていなさそうな（見ていない札が少ない）スートで始めて、相手に引かせる
        // ふつう：手札が多いスートで、続けて出せるようにする
        return profile.count ? mine * 3 - unseenCount(view, suit) : mine;
    };
    const suits = SUITS.filter(s => hand.some(c => suitOf(c) === s));
    const best = suits.reduce((a, b) => (score(b) > score(a) ? b : a));
    return highest(hand.filter(c => suitOf(c) === best));
}

// ヒント：人が操作する番に、CPU（揺れのない設定）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    const command = chooseCpuCommand(game, seat, PROFILES.strong);
    return command.type === 'play' ? { ...command, declare: true } : command;
}
