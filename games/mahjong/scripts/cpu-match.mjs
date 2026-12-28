/**
 * CPU 同士を多数回対局させて、最後まで終わるか・止まらないか・局の結果の内訳を数える
 * 使い方: node scripts/cpu-match.mjs [対局数] [east|south] [席ごとの強さ（easy,normal,strong を4つ。例: strong,normal,normal,normal）]
 *   例: node scripts/cpu-match.mjs 100 south
 *       node scripts/cpu-match.mjs 100 east strong,normal,normal,normal   （席ごとの平均順位が出る）
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors } from '../public/js/cpu-player.js';

const MAX_STEPS = 40000;

export function playMatch({ seed, length = 'east', levels, sanma = false }) {
    const game = new Game(['A', 'B', 'C', 'D'].slice(0, sanma ? 3 : 4).map(name => ({ name, isCPU: true })), { seed, length, sanma });
    const hands = [];
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, levels?.[seat])) break; // 進まなかった
        if (game.phase === 'result' && hands.at(-1) !== game.result) hands.push(game.result);
        steps++;
    }
    return { game, hands, steps };
}

// levels を渡すと、試合ごとに席を1つずつずらして打たせ、強さの並びの何番目かごとに順位の合計を数える（result.rankSum）
export function runMatches({ games, length = 'east', seedBase = 1, levels }) {
    const result = { finished: 0, stuck: [], hands: 0, agari: 0, tsumo: 0, ron: 0, draws: {}, yaku: {}, steps: 0, riichi: 0, calls: 0, rankSum: [0, 0, 0, 0], firsts: [0, 0, 0, 0] };
    for (let i = 0; i < games; i++) {
        const shift = i % 4;
        const seated = levels?.map((_, s) => levels[(s + shift) % 4]);
        const { game, hands, steps } = playMatch({ seed: seedBase + i, length, levels: seated });
        result.steps += steps;
        if (!game.isOver()) {
            result.stuck.push(seedBase + i);
            continue;
        }
        result.finished++;
        hands.forEach(h => {
            result.hands++;
            if (h.type === 'win') {
                h.wins.forEach(w => {
                    result.agari++;
                    result[w.tsumo ? 'tsumo' : 'ron']++;
                    if (w.riichi) result.riichi++;
                    if (w.melds.some(m => m.type !== 'ankan')) result.calls++;
                    w.yaku.forEach(y => { result.yaku[y.name] = (result.yaku[y.name] ?? 0) + 1; });
                });
            } else {
                result.draws[h.reason] = (result.draws[h.reason] ?? 0) + 1;
            }
        });
        // 順位（同点は席の早い方が上）。levels の何番目の強さの席かごとに足す
        const order = game.players.map(p => p.id).sort((a, b) => game.players[b].score - game.players[a].score || a - b);
        order.forEach((seat, rank) => { result.rankSum[(seat + shift) % 4] += rank + 1; });
        result.firsts[(order[0] + shift) % 4]++;
        const total = game.players.reduce((s, p) => s + p.score, 0);
        if (total !== 100000) throw new Error(`点数の合計が合いません（シード ${seedBase + i}: ${total}）`);
    }
    // wins は、強さの並びごとの1位の数（scripts/cpu-strength.mjs が読む形）
    result.wins = [...result.firsts];
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 50);
    const length = process.argv[3] ?? 'east';
    const levels = process.argv[4]?.split(',');
    if (levels && levels.length !== 4) throw new Error('強さは4席ぶん、カンマ区切りで並べます');
    const started = Date.now();
    const r = runMatches({ games, length, levels });
    console.log(`${games}対局（${length === 'south' ? '半荘戦' : '東風戦'}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck.length}${r.stuck.length ? `（シード ${r.stuck.join(', ')}）` : ''}`);
    if (levels) levels.forEach((level, i) => console.log(`${i + 1}番目（${level}）の平均順位 ${(r.rankSum[i] / Math.max(1, r.finished)).toFixed(2)}・1位 ${(100 * r.firsts[i] / Math.max(1, r.finished)).toFixed(1)}%`));
    console.log(`局 ${r.hands}（1対局あたり ${(r.hands / Math.max(1, r.finished)).toFixed(1)}）・和了 ${r.agari}（ツモ ${r.tsumo}・ロン ${r.ron}・立直 ${r.riichi}・鳴き ${r.calls}）`);
    console.log(`流局 ${JSON.stringify(r.draws)}`);
    const yaku = Object.entries(r.yaku).sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n}`).join('・');
    console.log(`役 ${yaku}`);
}