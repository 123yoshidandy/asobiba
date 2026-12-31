/**
 * CPU 同士を対戦させて、勝率・回数・打数・1打の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [目標の点]
 */
import Game from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ levels, seed, target = 100 }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true })), { seed, target });
    const times = [[], []];
    let fouls = 0;
    while (!game.isOver()) {
        const seat = game.current;
        const started = performance.now();
        if (!runCpuStep(game, PROFILES[levels[seat]])) break;
        times[seat].push(performance.now() - started);
        const last = game.events.filter(e => e.type === 'flick').at(-1);
        if (!last.valid) fouls++;
    }
    return { game, times, fouls };
}

// scripts/cpu-strength.mjs が使う。1局ごとに席を入れ替える
export function runMatches({ games, a, b, seedBase = 1 }) {
    const r = { winsA: 0, winsB: 0, draws: 0, stuck: 0 };
    for (let seed = seedBase; seed < seedBase + games; seed++) {
        const swap = seed % 2 === 0;
        const levels = swap ? [b, a] : [a, b];
        const { game } = playMatch({ levels, seed });
        if (!game.isOver()) { r.stuck++; continue; }
        if (game.winner === null) r.draws++;
        else if ((game.winner === 0) !== swap) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 6);
    const a = process.argv[3] ?? 'normal';
    const b = process.argv[4] ?? 'easy';
    const target = Number(process.argv[5] ?? 100);
    let wins = 0;
    const rows = [];
    for (let i = 0; i < games; i++) {
        const flip = i % 2 === 1;
        const { game, times, fouls } = playMatch({ levels: flip ? [b, a] : [a, b], seed: 1 + i, target });
        if (game.winner !== null && (game.winner === 0) !== flip) wins++;
        rows.push(`${game.state.history.length}回/${game.commands.length}打/反則${fouls}/${game.state.totals.join('-')}/最長${Math.max(...times[0], ...times[1]).toFixed(0)}ms`);
        console.log(rows.at(-1));
    }
    console.log(`${a} 対 ${b}：${a} の勝ち ${wins}/${games}`);
}
