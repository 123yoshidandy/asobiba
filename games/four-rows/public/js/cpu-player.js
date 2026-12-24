/**
 * CPU の手を決める（DOM に依存しない）
 * これから出る目と、まだ公開されていないほかの人の選択は見ない。迷いはシードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：付けられる手と「付けない」から、でたらめに選ぶ
 * - ふつう：飛ばしが3つまでなら、いちばん飛ばしの少ない手を選ぶ
 * - つよい：付けて伸びる点と、飛ばして失う見込み（出やすい和ほど大きい）を比べる
 * - ヒント：つよいと同じ
 */

import { LAST, LOCK_NEED, MAX_PENALTY, PENALTY, posOf, lastPos, crosses, movesFor, colorSums } from './game.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'easy' },
    normal: { kind: 'normal' },
    strong: { kind: 'strong' },
    hint: { kind: 'strong' }
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ Math.imul(seat + 1, 40503)) >>> 0);

const skipOf = (rows, move) => posOf(move.row, move.num) - lastPos(rows[move.row]) - 1;

// 2個の和の出やすさ（6の目2つ）
const chance = (num) => (6 - Math.abs(7 - num)) / 36;

const WEIGHTS = { gap: 0.2, prob: 10, right: 0.57, lock: 0.8, pen: 1.5, flat: 0.47 };

// 付ける価値（点に換算）。飛ばした位置ごとに、のちに付けられたはずの見込みを引く
export function moveValue(rows, move, w = WEIGHTS) {
    const marks = rows[move.row];
    const pos = posOf(move.row, move.num);
    const n = crosses(marks);
    let value = (n + 1) * w.flat;
    if (pos === LAST) value += n + 2;
    const from = lastPos(marks) + 1;
    for (let p = from; p < pos; p++) {
        const num = move.row < 2 ? p + 2 : 12 - p;
        value -= w.gap + chance(num) * w.prob;
    }
    // 序盤に右へ進みすぎると、あとが続かない
    value -= Math.max(0, pos - (n + 1) * 1.6 - 2) * w.right;
    // 5つそろうと右端を狙える
    if (n + 1 === LOCK_NEED) value += w.lock;
    return value;
}

const bestOf = (rows, moves, w) => moves.reduce((best, m) => {
    const value = moveValue(rows, m, w);
    return !best || value > best.value ? { move: m, value } : best;
}, null);

const toCommand = (move) => (move ? { type: 'mark', row: move.row, num: move.num } : { type: 'pass' });

// 白の手を、番の人は色の手と合わせて考える
function strongMove(game, seat, w = WEIGHTS) {
    const player = game.players[seat];
    const moves = game.moves(seat);
    const active = seat === game.turn;
    // 失敗の重み（終わりを早める分も足す）
    const penalty = PENALTY * (player.penalty + 1 >= MAX_PENALTY ? 1.4 : w.pen);
    if (game.phase === 'color') {
        const best = bestOf(player.rows, moves, w);
        const floor = game.activeMarked ? 0 : -penalty;
        return best && best.value > floor ? best.move : null;
    }
    if (!active) {
        const best = bestOf(player.rows, moves, w);
        return best && best.value > 0 ? best.move : null;
    }
    const later = (rows) => bestOf(rows, movesFor(rows, colorSums(game.dice), game.locked), w);
    let pick = null;
    for (const move of [null, ...moves]) {
        const rows = player.rows.map(r => [...r]);
        let value = 0;
        if (move) {
            value = moveValue(rows, move, w);
            rows[move.row].push(posOf(move.row, move.num));
        }
        const second = later(rows);
        const floor = move ? 0 : -penalty;
        value += Math.max(floor, second?.value ?? floor);
        if (!pick || value > pick.value) pick = { move, value };
    }
    return pick.move;
}

function normalMove(game, seat) {
    const player = game.players[seat];
    const moves = game.moves(seat);
    if (!moves.length) return null;
    const best = moves.reduce((a, b) => (skipOf(player.rows, b) < skipOf(player.rows, a) ? b : a));
    const forced = game.phase === 'color' && seat === game.turn && !game.activeMarked;
    return skipOf(player.rows, best) <= (forced ? 4 : 3) ? best : null;
}

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    if (game.phase === 'roll') return { type: 'roll' };
    if (profile.kind === 'strong') return toCommand(strongMove(game, seat, profile.w));
    if (profile.kind === 'normal') return toCommand(normalMove(game, seat));
    const all = [null, ...game.moves(seat)];
    return toCommand(all[Math.floor(cpuRandom(game, seat)() * all.length)]);
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const command = choose(game, seat, profile);
    return command ? game.applyCommand(seat, command) : false;
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return choose(game, seat, PROFILES.hint);
}
