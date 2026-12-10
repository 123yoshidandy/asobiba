/**
 * CPU と、時刻で起きること（玉が出る・CPU の印・CPU の宣言・宣言の受け付けの終わり）
 *
 * ビンゴは運のゲームで、CPU の強さは「どれだけ早く、見逃さずに印をつけて、そろったらすぐ宣言するか」に出す
 * - 印：玉が出てから、強さに応じた反応の時間のあとに、その数字を持つマスに印をつける。
 *   やさしいは、ときどき（カードが多いほど増える）見逃し、あとから数個の玉が出るうちに気づく。つよいは見逃さない
 * - 宣言：形がそろってから、強さに応じた時間のあとに宣言する。やさしいは、ときどき1〜2個ぶん気づくのが遅れる。
 *   やさしいは、リーチ（あと1マス）のときに、あわててそろっていないのに宣言して、お手つきになることがある
 * - 乱数はゲームの乱数を使わず、「シード・席・数字（や玉の数）」から作った別の乱数で決める（同じ記録からは同じ時刻になり、再現がずれない）
 * 自分の手のヒント（suggest）は、CPU の強さに関係しない
 * どの操作も人と同じ applyCommand を通るので、そのまま記録・再現できる
 */

import { createRandom } from './random.js';
import { needOf, reachCells } from './card.js';
import { normalizeLevel } from './game.js';

export { normalizeLevel };

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// react：玉が出てから印をつけるまで（ミリ秒）、miss：見逃す割合、recover：見逃した数字に、次の玉が出るたびに気づく割合、
// claim：形がそろってから宣言するまで、overlook：宣言を1〜2個ぶん遅らせる割合、falseRate：リーチの玉ごとに、あわててお手つきをする割合
// cardsMiss：カードが1枚増えるごとに、見逃す割合が増える倍率
export const PROFILES = {
    easy: { react: [1800, 4300], miss: 0.26, recover: 0.25, claim: [1500, 3400], overlook: 0.4, falseRate: 0.05, cardsMiss: 0.35 },
    normal: { react: [1300, 3300], miss: 0.08, recover: 0.5, claim: [1100, 2500], overlook: 0.08, falseRate: 0, cardsMiss: 0.25 },
    strong: { react: [700, 1700], miss: 0, recover: 1, claim: [450, 1200], overlook: 0, falseRate: 0, cardsMiss: 0 }
};

const lerp = ([lo, hi], r) => Math.round(lo + (hi - lo) * r);

// 数のならびを混ぜて 32 ビットにする
function mix(...values) {
    let h = 0x9E3779B9;
    for (const value of values) {
        h = Math.imul((h ^ (value | 0)) >>> 0, 0x85EBCA6B) >>> 0;
        h = (h ^ (h >>> 15)) >>> 0;
    }
    return h;
}

// 席・理由・数ごとの乱数（ゲームの乱数とは別）
const rngOf = (game, seat, ...keys) => createRandom(mix(game.options.seed, seat + 1, ...keys));

// 席の強さ（levels があれば席ごと、なければゲームの強さ）
const profileOf = (game, seat, levels) => PROFILES[normalizeLevel(levels?.[seat] ?? game.level)];

// ---- 印をつける時刻 ----

const dueCache = new WeakMap();

// seat の CPU が、出た数字 number に印をつける時刻（まだ分からなければ Infinity）
// 見逃したときは、あとから出た玉のたびに、recover の割合で気づく（その玉が出た時刻のあとの反応の時間）
function markDue(game, seat, number, profile) {
    let cache = dueCache.get(game);
    if (!cache) dueCache.set(game, cache = new Map());
    const key = `${seat}:${number}:${profile.miss}:${profile.react[0]}`;
    if (cache.has(key)) return cache.get(key);
    const index = game.called.indexOf(number);
    const random = rngOf(game, seat, 1, number);
    const react = lerp(profile.react, random());
    const missRate = Math.min(0.9, profile.miss * (1 + profile.cardsMiss * (game.options.cards - 1)));
    let due = Infinity;
    if (random() >= missRate) {
        due = game.calledAt[index] + react;
    } else {
        for (let j = index + 1; j < game.called.length; j++) {
            if (rngOf(game, seat, 2, number, j)() < profile.recover) {
                due = game.calledAt[j] + react;
                break;
            }
        }
    }
    if (due !== Infinity) cache.set(key, due);
    return due;
}

// ---- 次に起きること ----

// 起きる順の優先（同じ時刻なら、印 → 宣言 → 受け付けの終わり → 玉）
const ORDER = { mark: 0, claim: 1, close: 2, draw: 3 };

// CPU の席 seat の、次の印（なければ null）
function nextMark(game, seat, profile) {
    if (game.options.auto) return null;
    let best = null;
    for (const item of game.markable(seat)) {
        const due = markDue(game, seat, item.number, profile);
        if (due === Infinity) continue;
        if (!best || due < best.due) best = { type: 'mark', seat, card: item.card, cell: item.cell, due };
    }
    return best;
}

// CPU の席 seat の、次の宣言（なければ null）。そろっていないのに宣言するお手つきも含む
function nextClaim(game, seat, profile) {
    const player = game.players[seat];
    if (player.fouled || game.claims.some(c => c.seat === seat)) return null;
    if (player.completedAt !== null) {
        const random = rngOf(game, seat, 3);
        let due = player.completedAt + lerp(profile.claim, random());
        if (random() < profile.overlook) due += game.interval * (1 + Math.floor(random() * 2));
        return { type: 'claim', seat, due };
    }
    // あわてて宣言する（リーチのときだけ。最後に出た玉ごとに決める）
    if (profile.falseRate > 0 && game.called.length > 0 && player.cards.some(card => reachCells(card.marks, game.options.mode).length > 0)) {
        const random = rngOf(game, seat, 4, game.called.length);
        if (random() < profile.falseRate) return { type: 'claim', seat, due: game.lastDrawT + lerp([900, 3200], random()) };
    }
    return null;
}

// 次に起きること（いちばん早いもの）。なければ null。levels：席ごとの強さ（CPU どうしの対戦で比べるとき）
// 玉と受け付けの終わりは、だれのものでもない（記録の席は 0）
export function nextEvent(game, levels = null) {
    if (game.isOver()) return null;
    let best = null;
    const consider = (event) => {
        if (!event || event.due === Infinity) return;
        const rank = ORDER[event.type];
        if (!best || event.due < best.due || (event.due === best.due && rank < ORDER[best.type])) best = event;
    };
    game.players.forEach((player, seat) => {
        if (!player.isCPU) return;
        const profile = profileOf(game, seat, levels);
        consider(nextMark(game, seat, profile));
        consider(nextClaim(game, seat, profile));
    });
    consider({ type: 'close', seat: 0, due: game.endDue() });
    consider({ type: 'draw', seat: 0, due: game.drawDue() });
    return best;
}

// 起きることを、ゲームに通す形に直す（記録の時刻は、起きる時刻そのもの）
const commandOf = (event) => {
    if (event.type === 'mark') return { type: 'mark', card: event.card, cell: event.cell, t: event.due };
    return { type: event.type, t: event.due };
};

// t の時刻までに来たことをすべて起こす。起こした数を返す
export function runUntil(game, t, limit = 500, levels = null) {
    let moved = 0;
    while (moved < limit && !game.isOver()) {
        const next = nextEvent(game, levels);
        if (!next || next.due > t) break;
        if (!game.applyCommand(next.seat, commandOf(next))) break;
        moved += 1;
    }
    return moved;
}

// ---- ヒント ----

// 印をつけるマスの選び方：つけると、いちばん近い形に近づくマス
function bestMark(game, seat) {
    let best = null;
    for (const item of game.markable(seat)) {
        const marks = game.players[seat].cards[item.card].marks.slice();
        marks[item.cell] = true;
        const need = needOf(marks, game.options.mode);
        if (!best || need < best.need) best = { ...item, need };
    }
    return best;
}

// おすすめ（ヒントとオンラインの試験で使う。CPU の強さには関係しない）
// 印をつけられる数字があればその印、形がそろっていれば宣言。そうでなければ、待たずに次へ進める早送り（宣言があれば close、なければ draw）
// 画面のヒントは、印と宣言だけを使う。早送りは、時計を進めずに打つ試験のため（ローカルの対戦は受け付けず、オンラインの定義は受け付ける）
export function suggest(game, seat) {
    if (game.isOver() || !game.players[seat]) return null;
    const player = game.players[seat];
    const mark = game.options.auto ? null : bestMark(game, seat);
    if (mark) return { type: 'mark', card: mark.card, cell: mark.cell };
    if (!player.fouled && game.hasBingo(seat) && !game.claims.some(c => c.seat === seat)) return { type: 'claim' };
    if (game.claims.length > 0 || game.called.length >= 75) return { type: 'close' };
    return { type: 'draw' };
}
