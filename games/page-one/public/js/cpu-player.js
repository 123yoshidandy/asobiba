/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札は のぞかない。このラウンドで場に出た札は全員が見ているので、数えてよい）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 出す札：
 *   - 親のとき：ほかの人がそのスートを持っていなさそうな（まだ見ていない札が少ない）スートで、手札の一番高い札から出す。
 *     高い札から出すのは、場を取って親を続けるためと、残った手札の点を減らすため
 *   - 親でないとき：出せる札のうち、ジョーカー以外の一番高い札。場を取って、次の親になる
 *   - ジョーカーは、ほかに出せる札がないときと、手札が2枚以下のときに出す（持ったまま残ると15点なので）
 * - 宣言：残りが1枚か0枚になるときに、「ページワン」「ストップ」を宣言する。忘れることがある（やさしい 53%・ふつう 25%・つよい 0%）
 * - easy（やさしい）は、始めたばかりの人のように、ジョーカーをすぐ使い、弱い札から出す（場が取れず、点の大きい札が残る）。宣言もよく忘れる
 * - normal（ふつう）は、上の決め方のうち、親のときのスートの選び方を「手札が多いスート」だけにし、ときどきの誤り（2割）を混ぜる
 * - strong（つよい）は、2〜4人では、見えていない札を何度も配り直し、候補の札ごとにラウンドの終わりまで打って選ぶ（search.js。回数で打ち切る）。
 *   5人では、誤りなくスートを数えて選ぶ（ヒントはいつもこちら）
 */

import { suitOf, rankOf, isJoker, SUITS, RANKS } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { evaluate } from './search.js';

export const PROFILES = {
    easy: { poor: true, forget: 0.53 }, // ジョーカーをすぐ使い、弱い札から出す
    normal: { count: false, blunder: 0.2, forget: 0.25 },
    // search：配り直す回数・読みの中の打ち方の揺れ・途中のラウンドで点の差を勝ちの見込みに直す幅・読む場の数・
    // いつもの決め方の札を変えるのに要る差・読みを使う人数の上限（5人では、差が出なかった）
    strong: { count: true, blunder: 0, forget: 0, search: { worlds: 300, care: 10, scale: 20, horizon: 30, margin: 0.01, maxPlayers: 4 } },
    hint: { count: true, blunder: 0, forget: 0 }, // ヒントの決め方（配り直して読むことはしない。選べる強さではない）
    random: { random: true, forget: 0.4 } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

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
    if (view.mustDraw) return { type: 'draw' };
    const random = cpuRandom(game, seat);
    const card = profile.search && view.legal.length > 1 && view.players.length <= profile.search.maxPlayers ? decideBySearch(view, random, profile) : decidePlay(view, random, profile);
    // 残りが1枚か0枚になるときは宣言する。忘れることがある
    const remain = view.hand.length - 1;
    const declare = remain <= 1 && random() >= profile.forget;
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

// 見比べの揺れで損をしないように、差が margin 以下なら、いつもの決め方の札を出す
function decideBySearch(view, random, profile) {
    const usual = decidePlay(view, random, profile);
    const values = evaluate(view, view.legal, random, profile.search);
    const best = values.indexOf(Math.max(...values));
    const kept = view.legal.indexOf(usual);
    return values[best] - values[kept] > (profile.search.margin ?? 0) ? view.legal[best] : usual;
}

export function decidePlay(view, random, profile = PROFILES.normal) {
    const legal = view.legal;
    if (legal.length === 1) return legal[0];
    // やさしい：ジョーカーがあればすぐ出す。なければ、一番弱い札
    if (profile.poor) return legal.some(isJoker) ? 'JK' : legal.reduce((a, b) => (rankOf(b) < rankOf(a) ? b : a));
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
    const command = chooseCpuCommand(game, seat, PROFILES.hint);
    return command.type === 'play' ? { ...command, declare: true } : command;
}
