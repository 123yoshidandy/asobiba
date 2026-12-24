/**
 * CPU とヒント。その席のビューだけから決める（ほかの人の手札・選んだ札・山の順番は見ない）
 */

import { CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';
import { createRandom, hashSeed } from './random.js';
import { createGameView } from './game-view.js';
import { COURSES, DECKS, TIRED, valueOf, moveOf, resolve, slipstream, exhausted } from './game.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const normalizeLevel = createNormalizeLevel();

// つよい：ほかの人の札を仮に決めて走らせる回数
export const SAMPLES = 40;
export const TUNING = { save: 0.45, tired: 1.6, second: 0.35 };

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

const unique = (cards) => [...new Set(cards)];
const combos = (view) => unique(view.hand.r).flatMap(r => unique(view.hand.s).map(s => ({ type: 'play', r, s })));

// 大きい札は、ゴールが近くなるまで残したい
const spend = (card, left) => (left <= 14 ? 0 : (valueOf(card) - 4) * TUNING.save * (card === TIRED ? 0 : 1));

function strongChoice(view, list, random) {
    const { road, finish } = COURSES[view.course];
    const me = view.you;
    const totals = list.map(() => 0);
    for (let n = 0; n < SAMPLES; n++) {
        const guess = view.riders.map(r => DECKS[r.type][Math.floor(random() * 5)]);
        list.forEach((command, i) => {
            const riders = view.riders.map(r => ({ ...r }));
            const cards = riders.map((r, k) => (r.seat === me ? command[r.type] : guess[k]));
            resolve(road, riders, cards);
            if (riders.some(r => r.pos >= finish)) {
                const first = riders.reduce((a, b) => (b.pos > a.pos || (b.pos === a.pos && b.lane < a.lane) ? b : a));
                totals[i] += first.seat === me ? 1000 + first.pos : riders.filter(r => r.seat === me).reduce((s, r) => s + r.pos, 0) - 500;
                return;
            }
            slipstream(road, riders);
            const tired = exhausted(riders);
            const own = riders.filter(r => r.seat === me);
            const [lead, back] = own.map(r => r.pos).sort((a, b) => b - a);
            let value = lead + back * TUNING.second;
            for (const r of own) {
                value -= spend(command[r.type], finish - r.pos);
                if (tired.includes(r)) value -= TUNING.tired * (road[r.pos] === 'u' ? 0.7 : 1);
            }
            totals[i] += value;
        });
    }
    let best = 0;
    totals.forEach((v, i) => { if (v > totals[best]) best = i; });
    return list[best];
}

// ふつう：坂の決まりを見て、大きい札を少し残しながら、遠くへ進む
function plainChoice(view) {
    const { road, finish } = COURSES[view.course];
    const pick = (type) => {
        const rider = view.riders.find(r => r.seat === view.you && r.type === type);
        const score = (card) => moveOf(road, rider.pos, card) - spend(card, finish - rider.pos);
        return view.hand[type].reduce((a, b) => (score(b) > score(a) ? b : a));
    };
    return { type: 'play', r: pick('r'), s: pick('s') };
}

export function decide(view, level, random) {
    const list = combos(view);
    const anyOf = () => list[Math.floor(random() * list.length)];
    if (level === 'easy') return anyOf();
    if (level === 'normal') return random() < 0.25 ? anyOf() : plainChoice(view);
    return strongChoice(view, list, random);
}

const cpuRandom = (game, seat) => createRandom(hashSeed(`${game.options.seed}:${seat}:${game.round}`));

export function chooseCpuCommand(game, seat, level) {
    return decide(createGameView(game, seat), normalizeLevel(level), cpuRandom(game, seat));
}

export function runCpuStep(game, seat, level) {
    if (game.applyCommand(seat, chooseCpuCommand(game, seat, level))) return true;
    return game.applyCommand(seat, { type: 'play', r: game.hands[seat].r[0], s: game.hands[seat].s[0] });
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, 'strong');
}
