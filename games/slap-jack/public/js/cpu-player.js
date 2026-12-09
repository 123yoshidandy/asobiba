/**
 * CPU と、時刻で起きること（自動でめくる・CPU の「押す」・時間切れ）
 *
 * CPU の「押す」：場が変わるたびに、押すかどうかと、押すまでの時間を決め直す
 * - 押せる場（ジャック・設定がONなら同じ数字）なら、強さに応じた反応の時間で押す（ときどき見落とす）
 * - 押せなくても、10 か Q（ジャックに似ている）が出ると、強さに応じた割合でまちがえて押す
 * 乱数はゲームの乱数を使わず、「シード・席・場の版」から作った別の乱数で決める（同じ記録からは同じ時刻になり、再現がずれない）
 * 自動でめくる時刻はゲームが決める（手番が来てから、めくる間隔のあと。押したあとは少し待つ）
 * どの操作も人と同じ applyCommand を通るので、そのまま記録・再現できる
 */

import { cardRank, normalizeLevel } from './game.js';
import { createRandom } from './random.js';

// 強さごとの反応の時間（ミリ秒。mean を中心に ±spread でばらつく）・見落とす割合・まちがえて押す割合
export const CPU_LEVELS = {
    easy: { mean: 2300, spread: 1200, min: 1100, miss: 0.4, falseRate: 0.18 },
    normal: { mean: 800, spread: 520, min: 330, miss: 0.07, falseRate: 0.04 },
    strong: { mean: 640, spread: 400, min: 270, miss: 0.03, falseRate: 0.02 }
};
// 同じ数字（ジャックより気づきにくい）と、まちがえて押すときは、少し遅い
const PAIR_SLOWER = 1.2;
const FALSE_SLOWER = 1.25;
// ジャックに似ていて、まちがえやすい数（10・Q）
const LOOKALIKE = [10, 12];

// 2つの数を混ぜて 32 ビットにする
function mix(a, b) {
    let h = Math.imul((a ^ 0x9E3779B9) >>> 0, 0x85EBCA6B) ^ b;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35);
    return (h ^ (h >>> 16)) >>> 0;
}

// 場の版ごと・席ごとの乱数（ゲームの乱数とは別）
function cpuRandom(game, seat) {
    return createRandom(mix(mix(game.seed, seat + 1), game.tableVersion + 7919));
}

// 3つの乱数の平均で、真ん中に寄ったばらつき（-1〜1）
const bell = random => ((random() + random() + random()) / 3 - 0.5) * 2;

// CPU の席が、今の場で押す時刻（押さなければ Infinity）。level を省くとゲームの強さ
export function cpuSlapTime(game, seat, level = game.level) {
    const player = game.players[seat];
    if (!player?.isCPU || player.out || game.isOver) return Infinity;
    if (player.rangVersion === game.tableVersion) return Infinity;
    const reason = game.slappable();
    const top = game.top();
    const near = !reason && top !== null && LOOKALIKE.includes(cardRank(top));
    if (!reason && !near) return Infinity;
    const speed = CPU_LEVELS[normalizeLevel(level)];
    const random = cpuRandom(game, seat);
    const roll = random();
    if (reason ? roll < speed.miss : roll >= speed.falseRate) return Infinity;
    const slower = reason === 'pair' ? PAIR_SLOWER : reason ? 1 : FALSE_SLOWER;
    const delay = Math.max(speed.min, Math.round((speed.mean + bell(random) * speed.spread) * slower));
    return Math.max(game.changedAt + delay, player.lockUntil, game.lastT);
}

// 次に起きること（一番早いもの。同じ時刻なら押す（席の若い順）→ めくる → 時間切れ）。なければ null
// levels：席ごとの強さ（CPU どうしの対戦で比べるとき）
export function nextEvent(game, levels = null) {
    if (game.isOver) return null;
    let best = null;
    const consider = (event) => {
        if (event.due === Infinity) return;
        if (!best || event.due < best.due || (event.due === best.due && event.order < best.order)) best = event;
    };
    game.players.forEach((player, seat) => {
        if (!player.isCPU) return;
        consider({ type: 'slap', seat, due: cpuSlapTime(game, seat, levels?.[seat] ?? game.level), order: seat });
    });
    consider({ type: 'flip', seat: game.turn, due: game.flipDue(), order: 100 });
    consider({ type: 'timeup', seat: game.turn, due: Math.max(game.limitMs, game.lastT), order: 200 });
    return best;
}

// t の時刻までに来たことをすべて起こす。起こした数を返す
export function runUntil(game, t, limit = 100, levels = null) {
    let moved = 0;
    while (moved < limit && !game.isOver) {
        const next = nextEvent(game, levels);
        if (!next || next.due > t) break;
        if (!game.applyCommand(next.seat, { type: next.type, t: next.due })) break;
        moved += 1;
    }
    return moved;
}

// おすすめ（ヒントとオンラインの試験で使う）：押せる場なら押す、自分の番ならめくる。どちらでもなければ null
export function suggest(game, seat) {
    const player = game.players[seat];
    if (game.isOver || !player || player.out) return null;
    if (game.slappable()) return { type: 'slap', version: game.tableVersion };
    if (game.turn === seat && player.deck.length > 0) return { type: 'flip' };
    return null;
}
