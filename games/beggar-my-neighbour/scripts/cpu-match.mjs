/**
 * 自動でめくる席だけで、多数回の対戦を終わりまで流して、手数と終わり方を数える
 * （選ぶ手がないゲームなので、強さの比べ合いはしない。止まらずに終わるか、長さはどれくらいかを見る）
 * 使い方: node scripts/cpu-match.mjs [試合数] [人数 2か3]
 */

import Game from '../public/js/game.js';

export function playOut(seed, count = 2) {
    const game = new Game(Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: true })), { seed });
    let steps = 0;
    while (!game.isOver() && steps < 10000) {
        if (!game.autoStep()) break;
        steps++;
    }
    return { game, steps };
}

export function runSim({ games = 1000, count = 2, seedBase = 1 } = {}) {
    const result = { games, count, finished: 0, stuck: 0, reasons: { out: 0, limit: 0, loop: 0 }, plays: [], draws: 0 };
    for (let i = 0; i < games; i++) {
        const { game } = playOut(seedBase + i, count);
        if (!game.isOver()) { result.stuck++; continue; }
        result.finished++;
        result.reasons[game.reason]++;
        result.plays.push(game.plays);
        if (game.draw) result.draws++;
    }
    result.plays.sort((a, b) => a - b);
    const at = (q) => result.plays[Math.min(result.plays.length - 1, Math.floor(result.plays.length * q))];
    result.mean = Math.round(result.plays.reduce((a, b) => a + b, 0) / Math.max(1, result.plays.length));
    result.median = at(0.5);
    result.p90 = at(0.9);
    result.p99 = at(0.99);
    result.max = result.plays.at(-1);
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 1000);
    const counts = process.argv[3] ? [Number(process.argv[3])] : [2, 3];
    counts.forEach(count => {
        const { plays, ...rest } = runSim({ games, count });
        console.log(JSON.stringify(rest));
    });
}
