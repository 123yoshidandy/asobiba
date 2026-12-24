/**
 * CPU の手を決める（DOM に依存しない）
 * - CPU は伏せた札をのぞかない。使うのは「これまでにめくられて、全員が見た札」のうち、覚えている分だけ
 * - 強さの差は、覚えている量で付ける
 *   - easy（やさしい）：ほとんどでたらめにめくる。15% だけ、直前の2枚を覚えていたように選ぶ
 *   - normal（ふつう）：直近にめくられた数枚だけを覚えている
 *   - strong（つよい）：ほぼ全部を覚えている（古い札を、まれに忘れる）
 * - めくり方：覚えている中に同じ数字の2枚があれば、それをめくる。なければ、知らない札をめくり、
 *   1枚目と同じ数字を覚えていれば、それをめくる（3枚そろえるときは、3枚とも覚えている数字から）
 * - 3枚・4枚そろえで長いあいだ誰もそろえられないときは、次にそろうまで、見た札を全部使う（ヒントは除く）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 */

import { rankOf } from './game.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

// span：直近にめくられた何枚までを確かに覚えているか。keep：それより古い札を覚えている割合
export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% は少しだけ覚えている（glance）
    normal: { span: 7, keep: 0 },
    strong: { span: 20, keep: 0.85 },
    glance: { span: 2, keep: 0 },
    random: { random: true } // でたらめにめくる（強さを測る比較用。選べる強さではない）
};
// ヒントが覚えている量（CPU の強さの設定とは別に決める）
const HINT_PROFILE = { span: 8, keep: 0 };

const QUAD_SPAN = 3;
// 3枚・4枚そろえで、この手数のあいだ誰もそろえられないと、CPU は見た札を全部使う（どの強さでも、対局が終わるように）
export const STALL_TURNS = { 3: 18, 4: 24 };
const FULL_PROFILE = { span: Infinity, keep: 1 };

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った強さの名前を、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

// 32ビットの値をかき混ぜる（シード・席・手数から、別々の乱数の種を作る）
function mix(...values) {
    let h = 0x9E3779B9;
    for (const value of values) {
        h = Math.imul(h ^ (value >>> 0), 0x85EBCA6B);
        h ^= h >>> 13;
        h = Math.imul(h, 0xC2B2AE35);
        h ^= h >>> 16;
    }
    return h >>> 0;
}

// その席が覚えている札（位置 → 札）。場に残っている札だけ。今めくられている札は必ず入る
// 古い札を覚えているかは、席・位置・めくられた順から決まる（一度忘れた札は、もう一度めくられるまで思い出さない）
export function memoryOf(game, seat, profile = PROFILES.normal) {
    const memory = new Map();
    if (!profile.random) {
        const seen = game.seen;
        const last = new Map(); // 位置 → 最後にめくられた順
        seen.forEach((index, order) => last.set(index, order));
        for (const [index, order] of last) {
            if (game.taken[index] !== null) continue;
            const age = seen.length - 1 - order;
            // 4枚そろえは場所を4つ覚えないと取れないので、覚える枚数を増やす（少ないと終わらない）
            const kept = age < profile.span * (game.size === 4 ? QUAD_SPAN : 1)
                || mix(game.options.seed, seat + 1, (game.origin?.[index] ?? index) + 1, order + 1) / 2 ** 32 < (profile.keep ?? 0);
            if (kept) memory.set(index, game.cards[index]);
        }
    }
    game.open.forEach(index => memory.set(index, game.cards[index]));
    return memory;
}

const pickFrom = (list, random) => list[Math.floor(random() * list.length)];

// 覚えている札から、めくる位置を決める
function decide(game, seat, profile, random) {
    const legal = game.legalFor(seat);
    if (legal.length === 0) return null;
    if (profile.random) return pickFrom(legal, random);
    const memory = memoryOf(game, seat, profile);
    const unknown = legal.filter(index => !memory.has(index));

    if (game.open.length > 0) {
        // 2枚目から：1枚目と同じ数字を覚えていれば、それをめくる
        const rank = rankOf(game.cards[game.open[0]]);
        const partner = legal.find(index => memory.has(index) && rankOf(memory.get(index)) === rank);
        if (partner !== undefined) return partner;
        return pickFrom(unknown.length > 0 ? unknown : legal, random);
    }

    // 1枚目：覚えている中に、そろう枚数の同じ数字があれば、その1枚をめくる
    const byRank = new Map();
    for (const index of legal) {
        if (!memory.has(index)) continue;
        const rank = rankOf(memory.get(index));
        const same = [...(byRank.get(rank) ?? []), index];
        if (same.length === game.size) return same[0];
        byRank.set(rank, same);
    }
    return pickFrom(unknown.length > 0 ? unknown : legal, random);
}

// seat の CPU の操作を決める（状態は変えない）。番でなければ null
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || game.turn !== seat) return null;
    const random = createRandom(mix(game.options.seed, seat + 1, game.commands.length + 1, 0xC0FFEE));
    const stalled = profile !== HINT_PROFILE && !profile.random && game.turns - game.lastMatchTurn >= STALL_TURNS[game.size];
    // やさしいは、1手ごとに「でたらめ」か「少しだけ覚えている」かを引く（長引いている間は除く）
    const resolved = stalled ? FULL_PROFILE : profile.sensible === undefined ? profile
        : random() < profile.sensible ? PROFILES.glance : PROFILES.random;
    const index = decide(game, seat, resolved, random);
    return index === null ? null : { type: 'flip', index };
}

// CPU に1手打たせる。進んだら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const command = chooseCpuCommand(game, seat, profile);
    if (command && game.applyCommand(seat, command)) return true;
    // 万一決めた手が通らなければ、めくれる最初の札をめくる（止まらないように）
    const fallback = game.legalFor(seat)[0];
    return fallback !== undefined && game.applyCommand(seat, { type: 'flip', index: fallback });
}

// ヒント（おすすめの手）。直近にめくられた数枚から決める。CPU の強さには左右されない。番でなければ null
export function suggest(game, seat) {
    return chooseCpuCommand(game, seat, HINT_PROFILE);
}
