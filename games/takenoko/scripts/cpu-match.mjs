/**
 * CPU の強さと試合の長さを測る
 *   node scripts/cpu-match.mjs [試合数] [名前で絞り込み]
 *
 * easy：打てる手からの無作為が約85%、残りはふつうと同じ判断
 * normal：見落としとぶれのある CPU
 * strong：見落としもぶれもない同じ CPU
 * random：打てる手からランダムに選ぶ（ただし達成できる目標は達成する）
 */

import Game from '../public/js/game.js';
import { chooseCommand, CPU_STYLES } from '../public/js/cpu-player.js';
import { randomCommand } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

const GAMES = Number(process.argv[2] ?? 100);
const only = process.argv[3];
const MAX_COMMANDS = 4000;

const strategies = {
    easy: game => chooseCommand(game, game.current, CPU_STYLES.easy),
    normal: game => chooseCommand(game, game.current, CPU_STYLES.normal),
    strong: game => chooseCommand(game, game.current, CPU_STYLES.strong),
    random: (game, random) => randomCommand(game, random)
};

function play(names, seed, random) {
    const game = new Game(names.map((n, k) => ({ name: `${n}${k}`, isCPU: true })), { seed });
    for (let steps = 0; !game.isOver && steps < MAX_COMMANDS; steps++) {
        if (!game.applyCommand(game.current, strategies[names[game.current]](game, random))) {
            throw new Error(`${game.lastError} seed=${game.seed}`);
        }
    }
    return game;
}

function bench(lineup) {
    const stats = Object.fromEntries([...new Set(lineup)].map(n => [n, { wins: 0, games: 0, score: 0, done: 0 }]));
    let turns = 0;
    let stalls = 0;
    let finished = 0;
    const start = performance.now();
    for (let i = 0; i < GAMES; i++) {
        const shift = i % lineup.length;
        const names = lineup.map((_, k) => lineup[(k + shift) % lineup.length]);
        const game = play(names, 1000 + i * 7919, createRandom(i));
        if (!game.isOver) { stalls++; continue; }
        finished++;
        turns += game.commands.filter(c => c.command.type === 'endTurn').length;
        names.forEach((name, seat) => {
            const s = game.result.standings.find(e => e.seat === seat);
            stats[name].games++;
            stats[name].score += s.total;
            stats[name].done += s.count;
            if (game.result.winners.includes(seat)) stats[name].wins += 1 / game.result.winners.length;
        });
    }
    const ms = performance.now() - start;
    console.log(`[${lineup.join(' vs ')}] ${GAMES}試合（終わらない ${stalls}）/ 平均 ${(turns / Math.max(1, finished)).toFixed(1)}手番 / ${(ms / GAMES).toFixed(0)}ms/試合`);
    console.log(`  ${Object.entries(stats).map(([n, s]) => `${n}: 勝率 ${(100 * s.wins / Math.max(1, s.games)).toFixed(1)}% 平均 ${(s.score / Math.max(1, s.games)).toFixed(1)}点 目標 ${(s.done / Math.max(1, s.games)).toFixed(1)}枚`).join(' / ')}`);
}

// 1局を打ち、勝った席の並びを返す（引き分けは空、終わらなければ null）
const winnersOf = (seats, seed) => {
    const game = play(seats, seed, createRandom(seed));
    return game.isOver ? game.result.winners : null;
};

// 強さを測る道具（scripts/cpu-strength.mjs）から呼ぶ形。同じ配りを人数分、強さの並びを1席ずつずらして打つ
// wins は levels の位置ごと。seedBase は開始番号（1なら最初の配りから）
export function runMatches({ games, levels, seedBase = 1 }) {
    const n = levels.length;
    const wins = Array(n).fill(0);
    let finished = 0;
    let stuck = 0;
    let draws = 0;
    for (let i = 0; i < games; i++) {
        const k = seedBase - 1 + i;
        const shift = k % n;
        const winners = winnersOf(levels.map((_, seat) => levels[(seat + shift) % n]), 1000 + Math.floor(k / n));
        if (!winners) {
            stuck++;
            continue;
        }
        finished++;
        if (!winners.length) draws++;
        for (const seat of winners) wins[(seat + shift) % n] += 1 / winners.length;
    }
    return { wins, draws, finished, stuck };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const lineups = [
        ['normal', 'normal'], ['normal', 'normal', 'normal'], ['normal', 'normal', 'normal', 'normal'],
        ['easy', 'easy'], ['normal', 'strong'], ['easy', 'normal'], ['easy', 'strong'], ['normal', 'random'], ['easy', 'random']
    ];
    for (const lineup of lineups) {
        if (!only || lineup.includes(only)) bench(lineup);
    }
}
