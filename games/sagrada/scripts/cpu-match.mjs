/**
 * CPU 同士を多数回対戦させて、勝率と平均点を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [人数] [席ごとの強さ（easy,normal,strong）]
 *   例: node scripts/cpu-match.mjs 400 2 easy,normal
 *   1人のとき：node scripts/cpu-match.mjs 400 1 normal [道具の枚数 1〜5]。目標の点（ラウンドトラックの合計）より多く取れた割合を数える
 * 席による有利を消すため、試合ごとに強さの並びを1つずつずらす（席0の強さは、試合 i では levels[(0 + i) % 人数]）
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

export const MAX_STEPS = 2000;

export function playMatch({ levels, seed, soloTools }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), { seed, soloTools });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        if (!runCpuStep(game)) break; // 進まなかった
        steps++;
    }
    return game;
}

// 強さごとに、勝ち（同点の勝ちは等分）・点の合計・席の数を数える
// wins は、渡した強さの並び（席を回す前の位置）ごとの勝ち数。引き分けの分け方を含め、scripts/cpu-strength.mjs が読む形
export function runMatches({ games, levels, seedBase = 1, soloTools }) {
    const kinds = [...new Set(levels)];
    const result = { finished: 0, stuck: 0, wins: levels.map(() => 0), draws: 0, byLevel: {}, scores: {}, seats: {} };
    kinds.forEach(k => { result.byLevel[k] = 0; result.scores[k] = 0; result.seats[k] = 0; });
    for (let i = 0; i < games; i++) {
        const rotated = levels.map((_, s) => levels[(s + i) % levels.length]);
        const game = playMatch({ levels: rotated, seed: seedBase + i, soloTools });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        if (!game.winners.length) result.draws++;
        game.winners.forEach(id => {
            result.wins[(id + i) % levels.length] += 1 / game.winners.length;
            result.byLevel[rotated[id]] += 1 / game.winners.length;
        });
        game.players.forEach((p, id) => {
            result.scores[rotated[id]] += p.result.total;
            result.seats[rotated[id]] += 1;
        });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 200);
    const count = Number(process.argv[3] ?? 2);
    const levels = (process.argv[4] ?? Array(count).fill('normal').join(',')).split(',');
    if (levels.length !== count) throw new Error('席の数と強さの数が合いません');
    const started = Date.now();
    const r = runMatches({ games, levels, soloTools: Number(process.argv[5] ?? 3) });
    console.log(`${games}試合（${count}人：${levels.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    Object.keys(r.byLevel).forEach(level => {
        const per = levels.filter(l => l === level).length;
        console.log(`${level}（${per}席）：1席あたりの勝率 ${(r.byLevel[level] / per / Math.max(1, r.finished) * 100).toFixed(1)}%・平均 ${(r.scores[level] / Math.max(1, r.seats[level])).toFixed(1)}点`);
    });
}
