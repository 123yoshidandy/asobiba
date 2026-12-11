/**
 * CPU の手を決める（DOM に依存しない）。人が足りない席が、伏せて出す札を選ぶ
 * - 見るのは、その席のビューだけ（賞品の並びと、ほかの人が伏せた札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 選ぶのは、手札から出す1枚だけ
 * - つよい：賞品の点（持ち越し込み）の価値と、相手の手札・これまでの出し方を見る。
 *   相手ごとに「賞品に対して、どれだけ上乗せ（または割り引き）して出す癖か」を過去のラウンドから数え、
 *   その癖で相手が出しそうな札（相手の手札の中で）を見積もる。見積もりのいちばん大きい札を、ちょうど上回る最小の札で勝ちにいく。
 *   ただし、勝つのに使う札の数が、取れる点より大きすぎるときは勝負せず、いちばん小さい札を捨てる
 * - ふつう：賞品の点に近い数の札を出す（持ち越しがあれば、持ち越し込みの点。13を超えれば13）。ときどき（4割）、1〜2だけずらす
 * - やさしい：ほとんどでたらめ（15% だけ、ふつうの決め方）
 * ヒント（suggest）は、つよいの選び方。選んだ強さには左右されない
 */

import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 },   // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { rule: 'normal', shift: 0.4 },
    strong: { rule: 'strong' },
    random: { random: true }    // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

// 今動かす CPU の席：まだ札を出していない CPU の席
export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

function cpuRandom(game, seat, salt = 0) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + salt * 7919), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const SLACK = 2;   // 勝つのに使う札の数が、取れる点よりこれ以上大きいときは勝負しない
const viewOf = (game, seat) => createGameView(game, seat, { since: game.logs.length });
const clamp13 = (v) => Math.max(1, Math.min(13, Math.round(v)));
const pickOne = (list, random) => list[Math.floor(random() * list.length)];

// hand の中で、target にいちばん近い札（同じ距離なら、random で片方）
export function nearestCard(hand, target, random) {
    const best = Math.min(...hand.map(c => Math.abs(c - target)));
    return pickOne(hand.filter(c => Math.abs(c - target) === best), random);
}

// ふつう：賞品（持ち越し込み）の点に近い札。ときどき 1〜2 だけずらす
export function matchingCard(view, random, shift = 0) {
    const hand = view.players[view.you].hand;
    let target = clamp13(view.stake);
    if (shift > 0 && random() < shift) target += (random() < 0.5 ? -1 : 1) * (random() < 0.5 ? 1 : 2);
    return nearestCard(hand, target, random);
}

// 相手 seat の癖：過去のラウンドで、出した札が賞品（持ち越し込み）よりどれだけ高かったか（平均。数が少ないうちは 0 に寄せる）
export function habitOf(view, seat) {
    let sum = 0;
    view.history.forEach(r => { sum += r.bids[seat] - clamp13(r.stake); });
    return sum / (view.history.length + 2);
}

// つよい：相手が出しそうな最大の札を見積もって、ちょうど上回る
export function strongCard(view, random) {
    const hand = view.players[view.you].hand;
    const lowest = Math.min(...hand);
    const stake = view.stake;
    let expected = 0;
    view.players.forEach(p => {
        if (p.id === view.you) return;
        const target = clamp13(clamp13(stake) + habitOf(view, p.id));
        expected = Math.max(expected, nearestCard(p.hand, target, () => 0));
    });
    const winning = hand.filter(c => c > expected);
    if (winning.length === 0) return lowest;
    const cheapest = Math.min(...winning);
    // 取れる点のわりに札が大きすぎるときは勝負しない（札のほうが高くつく）
    if (cheapest > stake + SLACK && hand.length > 2) return lowest;
    return cheapest;
}

export function decideBid(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    const hand = view.players[view.you].hand;
    if (profile.random) return pickOne(hand, random);
    if (profile.rule === 'strong') return strongCard(view, random);
    return matchingCard(view, random, profile.shift);
}

// ---- 入口 ----

// seat の CPU が出す手
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return { type: 'bid', card: decideBid(viewOf(game, seat), cpuRandom(game, seat), profile) };
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん小さい札を試す（必ず前に進める）
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const player = game.players[seat];
    if (game.isOver() || !player || player.bid !== null) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    return Boolean((command && game.applyCommand(seat, command)) || game.applyCommand(seat, { type: 'bid', card: Math.min(...player.hand) }));
}

// ヒント：札を出していない人に、つよいの選び方で札を返す。その席から見て知りえたことだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
