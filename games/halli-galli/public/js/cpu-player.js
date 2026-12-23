/**
 * CPU と、時刻で起きること（自動でめくる・CPU のベル）
 *
 * CPU のベル：見えているカードが変わるたびに、鳴らすかどうかと、鳴らすまでの時間を決め直す
 * - ちょうど5つの果物があれば、強さに応じた反応の時間で鳴らす（ときどき見落とす）
 * - なくても、4つか6つの果物があると、強さに応じた割合でまちがえて鳴らす
 * 乱数はゲームの乱数を使わず、「シード・席・場の版」から作った別の乱数で決める（同じ記録からは同じ時刻になり、再現がずれない）
 * 自動でめくる時刻はゲームが決める（前のカードをめくってから、めくる間隔のあと。ベルのあとは少し待つ）。人も CPU も同じ時刻でめくる
 * どの操作も人と同じ applyCommand を通るので、そのまま記録・再現できる
 */

import { fruitTotals, TARGET, normalizeLevel } from './game.js';
import { createRandom } from './random.js';

// 強さごとの反応の時間（ミリ秒。mean を中心に ±spread でばらつく）・見落とす割合・まちがえて鳴らす割合
export const CPU_LEVELS = {
    easy: { mean: 1300, spread: 600, min: 700, miss: 0.3, falseRate: 0.1 },
    normal: { mean: 1070, spread: 550, min: 550, miss: 0.09, falseRate: 0.045 },
    strong: { mean: 680, spread: 450, min: 280, miss: 0.04, falseRate: 0.025 }
};
// まちがえて鳴らすときは、5つのときより少し遅い（迷ってから押す）
const FALSE_SLOWER = 1.25;
// めくる速さ「はやい」では、やさしい・ふつうも少し急ぐ（次のカードで場が変わる前に鳴らせるように。つよいは間に合うので変えない）
const FAST_HURRY = 0.92;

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

// CPU の席が、今の場でベルを鳴らす時刻（鳴らさなければ Infinity）。level を省くとゲームの強さ
export function cpuRingTime(game, seat, level = game.level) {
    const player = game.players[seat];
    if (!player?.isCPU || game.isOver) return Infinity;
    if (player.rangVersion === game.tableVersion) return Infinity;
    const totals = fruitTotals(game.tops());
    const five = totals.includes(TARGET);
    const near = totals.some(total => total === TARGET - 1 || total === TARGET + 1);
    if (!five && !near) return Infinity;
    const speed = CPU_LEVELS[normalizeLevel(level)];
    const random = cpuRandom(game, seat);
    const roll = random();
    if (five ? roll < speed.miss : roll >= speed.falseRate) return Infinity;
    const hurry = game.speed === 'fast' && normalizeLevel(level) !== 'strong' ? FAST_HURRY : 1;
    const delay = Math.round(Math.max(speed.min, (speed.mean + bell(random) * speed.spread) * (five ? 1 : FALSE_SLOWER)) * hurry);
    return Math.max(game.changedAt + delay, player.lockUntil, game.lastT);
}

// 次に起きること（一番早いもの。同じ時刻ならベル（席の若い順）→ めくる）。なければ null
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
        consider({ type: 'ring', seat, due: cpuRingTime(game, seat, levels?.[seat] ?? game.level), order: seat });
    });
    consider({ type: 'flip', seat: 0, due: game.flipDue(), order: 100 }); // めくるのは誰のものでもない山札。記録の席は 0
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

// おすすめ（ヒントとオンラインの試験で使う）：5つなら鳴らす。そうでなければ、待たずに次をめくる早送り（flip）
// 画面のヒントは5つのときのベルだけを使う。flip は、時計を進めずに打つ試験のため（ローカルの対戦は受け付けず、オンラインの定義は受け付ける）
export function suggest(game, seat) {
    if (game.isOver || !game.players[seat]) return null;
    if (game.fives().length > 0) return { type: 'ring', version: game.tableVersion };
    return { type: 'flip' };
}
