/**
 * CPU とヒント。その席のビューだけから決める（ほかの人の手札と山札は見ない）
 */

import { CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';
import { createRandom, hashSeed } from './random.js';
import { createGameView } from './game-view.js';
import { CARDS, guarded, canDrive } from './game.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const normalizeLevel = createNormalizeLevel();

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

// 使える手と、捨てる手
function movesOf(view) {
    const plays = view.hand.flatMap((card, index) => view.targets[index].map(target => (
        CARDS[card].attack ? { type: 'play', index, target } : { type: 'play', index })));
    return { plays, discards: view.hand.map((_, index) => ({ type: 'discard', index })) };
}

// 手元に残しておきたい度合い。小さいものから捨てる
function keepValue(view, index) {
    const card = view.hand[index];
    const c = CARDS[card];
    const car = view.cars[view.you];
    const rest = view.goal - car.km;
    const sameBefore = view.hand.slice(0, index).filter(x => x === card).length;
    if (c.guards) return 100;
    if (c.km) {
        if (c.km > rest || (c.km === 200 && car.long >= 2)) return 0;
        return 30 + c.km / 10 - sameBefore * 8 + (c.km === rest ? 20 : 0);
    }
    if (c.fix) {
        if (guarded(car, c.fix)) return 1;
        const base = c.fix === 'hStop' ? 55 : c.fix === 'hLimit' ? 15 : 35;
        return base + (car.battle === c.fix ? 40 : 0) - sameBefore * 25;
    }
    const open = view.players.some(p => p.id !== view.you && !guarded(view.cars[p.id], card));
    return open ? (card === 'hLimit' ? 20 : 32) - sameBefore * 6 : 2;
}

// 相手の進み具合（大きいほど止めたい）
const threat = (view, seat) => view.cars[seat].km + (canDrive(view.cars[seat]) ? 60 : 0);

function strongMove(view, moves) {
    const car = view.cars[view.you];
    const score = (move) => {
        const card = view.hand[move.index];
        const c = CARDS[card];
        const rest = view.goal - car.km;
        if (c.km) {
            if (c.km === rest) return 1000;
            // 残りが小さくなりすぎて、手札の距離で埋まらない進み方は少し下げる
            const left = rest - c.km;
            const fits = left >= 100 || view.hand.some((x, i) => i !== move.index && CARDS[x].km === left);
            return 500 + c.km + (fits ? 30 : 0);
        }
        if (c.fix) return c.fix === 'hLimit' ? 450 : 800;
        if (c.attack) {
            const lead = view.cars[move.target].km - car.km;
            const danger = view.goal - view.cars[move.target].km <= 250;
            return (card === 'hLimit' ? 400 : 560) + lead / 5 + threat(view, move.target) / 10 + (danger ? 150 : 0);
        }
        // 守る札は、襲われたときに自動で防げるので持っておく。止まって困っているときと、山札が少ないときに出す
        const stuck = c.guards.includes(car.battle) || (card === 'sSiren' && (car.limited || !canDrive(car)));
        if (stuck) return 900;
        return view.reshuffled && view.drawCount < view.players.length * 3 ? 700 : 0;
    };
    const ranked = moves.plays.map(move => ({ move, value: score(move) })).filter(m => m.value > 0).sort((a, b) => b.value - a.value);
    if (ranked.length) return ranked[0].move;
    return moves.discards.map(move => ({ move, value: keepValue(view, move.index) })).sort((a, b) => a.value - b.value)[0].move;
}

function normalMove(view, moves, random) {
    const anyOf = (items) => items[Math.floor(random() * items.length)];
    if (moves.plays.length && random() < 0.85) {
        const drive = moves.plays.filter(m => CARDS[view.hand[m.index]].km);
        if (drive.length && random() < 0.5) return anyOf(drive);
        return anyOf(moves.plays);
    }
    const low = moves.discards.filter(m => !CARDS[view.hand[m.index]].guards);
    return anyOf(low.length ? low : moves.discards);
}

export function decide(view, level, random) {
    const moves = movesOf(view);
    const anyOf = (items) => items[Math.floor(random() * items.length)];
    if (level === 'strong') return strongMove(view, moves);
    if (level === 'easy') return moves.plays.length && random() < 0.45 ? anyOf(moves.plays) : anyOf(moves.discards);
    return normalMove(view, moves, random);
}

const cpuRandom = (game, seat) => createRandom(hashSeed(`${game.options.seed}:${seat}:${game.commands.length}`));

export function chooseCpuCommand(game, seat, level) {
    return decide(createGameView(game, seat), normalizeLevel(level), cpuRandom(game, seat));
}

export function runCpuStep(game, seat, level) {
    return game.applyCommand(seat, chooseCpuCommand(game, seat, level)) || game.applyCommand(seat, { type: 'discard', index: 0 });
}

export function suggest(game, seat) {
    if (game.isOver() || game.turn !== seat) return null;
    return chooseCpuCommand(game, seat, 'strong');
}
