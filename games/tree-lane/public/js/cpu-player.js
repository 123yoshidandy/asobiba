/**
 * CPU の手を決める（DOM に依存しない）
 * 使うのは、自分の手札・全員の庭・捨て札の一番上・山札の枚数だけ。相手の手札と山札の中身は見ない
 * 迷いは、シードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：でたらめに打つ
 * - ふつう：道が伸びる場所に置き、置いても困らない札を捨てる
 * - つよい：これから伸びる見込み、手札に残す権利、相手に渡る捨て札まで比べる
 * - ヒント：つよいと同じ
 */

import { speciesOf, numberOf, openSlots, bestPaths, pathPoints, key } from './rules.js';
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

export const WEIGHTS = { grow: 0.35, right: 1, keep: 0.25, room: 0.15, deny: 0.5 };

// 手札で、その種類を点にできそうな度合い（0〜1）。見えていない札が多いほど、相手が持っていそう
function rightChance(hand, garden, species, w) {
    const sum = hand.reduce((s, c) => s + (speciesOf(c) === species ? numberOf(c) : 0), 0);
    const planted = garden.reduce((s, c) => s + (speciesOf(c.card) === species ? numberOf(c.card) : 0), 0);
    return Math.min(1, (sum * w.right + 1) / (Math.max(6, 36 - planted - sum) * 0.55 + 1));
}

// 種類ごとの、いまの道の点と、これから伸びる見込み
function gardenValue(garden, species, w) {
    const paths = bestPaths(garden, species);
    const used = new Set(garden.map(c => key(c.x, c.y)));
    return paths.map((path, s) => {
        let value = path.points;
        const mine = garden.filter(c => speciesOf(c.card) === s);
        if (mine.length && w.grow) {
            // この種類を始めにした、数字の増える並びの長さ（終わりの木はあとから植えられる）
            const at = new Map(garden.map(c => [key(c.x, c.y), c]));
            const walk = (cell, cards) => {
                let best = pathPoints(cards) + (numberOf(cell.card) < 7 && openAround(cell, used) ? (8 - numberOf(cell.card)) * w.room : 0);
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const next = at.get(key(cell.x + dx, cell.y + dy));
                    if (next && numberOf(next.card) > numberOf(cell.card)) best = Math.max(best, walk(next, [...cards, next.card]));
                }
                return best;
            };
            const open = Math.max(...mine.map(c => walk(c, [c.card])));
            value += Math.max(0, open - path.points) * w.grow;
        }
        return value;
    });
}

const openAround = (cell, used) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !used.has(key(cell.x + dx, cell.y + dy)));

// 庭と手札の良さ
function evaluate(game, hand, garden, w) {
    const values = gardenValue(garden, game.species, w);
    let total = 0;
    values.forEach((v, s) => {
        total += v * (w.keep ? 0.25 + rightChance(hand, garden, s, w) : 1);
    });
    if (w.keep) {
        for (const c of hand) total += numberOf(c) * w.keep * Math.min(1, values[speciesOf(c)] / 4);
    }
    return total;
}

// 手札から1枚植えて1枚捨てる、いちばん良い組
function bestPlan(game, seat, hand, w) {
    const player = game.players[seat];
    const slots = openSlots(player.garden);
    let best = null;
    for (const card of hand) {
        const rest = hand.filter(c => c !== card);
        for (const { x, y } of slots) {
            const garden = [...player.garden, { card, x, y }];
            // 枝分かれできる置き方を少し好む
            const value = evaluate(game, rest, garden, w) + openSlots(garden).length * 0.05;
            if (!best || value > best.value) best = { card, x, y, value };
        }
    }
    return best;
}

// 相手がその札を引くと、どれだけ得をするか
function giftValue(game, seat, card, w) {
    const next = game.players[(seat + 1) % game.players.length];
    const before = gardenValue(next.garden, game.species, w).reduce((a, b) => a + b, 0);
    let gain = 0;
    for (const { x, y } of openSlots(next.garden)) {
        const after = gardenValue([...next.garden, { card, x, y }], game.species, w).reduce((a, b) => a + b, 0);
        gain = Math.max(gain, after - before);
    }
    return gain;
}

function bestDiscard(game, seat, w) {
    const player = game.players[seat];
    let best = null;
    for (const card of player.hand) {
        const rest = player.hand.filter(c => c !== card);
        let value = evaluate(game, rest, player.garden, w);
        // まだ植えられる札は、残しておきたい
        const slot = bestPlan(game, seat, [card], { ...w, keep: 0 });
        value -= (slot.value - evaluate(game, [], player.garden, { ...w, keep: 0 })) * 0.2;
        if (w.deny) value -= giftValue(game, seat, card, w) * w.deny + (w.keep ? numberOf(card) * 0.05 : 0);
        if (!best || value > best.value) best = { card, value };
    }
    return best.card;
}

// 捨て札の一番上が役に立てば取り、そうでなければ山札
function bestSource(game, seat, w) {
    const player = game.players[seat];
    const sources = game.sources();
    const now = bestPlan(game, seat, player.hand, w).value;
    let best = null;
    for (const from of sources) {
        if (from === -1) continue;
        const card = game.players[from].discards.at(-1);
        const gain = bestPlan(game, seat, [...player.hand, card], w).value - now;
        if (!best || gain > best.gain) best = { from, gain };
    }
    if (best && (best.gain > (w.keep ? 2 : 1) || !sources.includes(-1))) return best.from;
    return -1;
}

const WEAK = { grow: 0.2, right: 0, keep: 0, room: 0, deny: 0 };

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    const player = game.players[seat];
    if (profile.kind === 'easy') {
        const random = cpuRandom(game, seat);
        const pick = (list) => list[Math.floor(random() * list.length)];
        if (game.phase === 'draw') return { type: 'draw', from: pick(game.sources()) };
        if (game.phase === 'place') return { type: 'place', card: pick(player.hand), ...pick(openSlots(player.garden)) };
        return { type: 'discard', card: pick(player.hand) };
    }
    const w = profile.kind === 'strong' ? profile.w ?? WEIGHTS : WEAK;
    if (game.phase === 'draw') return { type: 'draw', from: bestSource(game, seat, w) };
    if (game.phase === 'place') {
        const { card, x, y } = bestPlan(game, seat, player.hand, w);
        return { type: 'place', card, x, y };
    }
    return { type: 'discard', card: bestDiscard(game, seat, w) };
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
