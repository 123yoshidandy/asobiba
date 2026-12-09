/**
 * CPU 同士を多数回対戦させて、勝率・点・関係の勝率・手数・終わり方を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を5つ）] [ルール（all・none・既定は default）] [ラウンドの数]
 *   例: node scripts/cpu-match.mjs 300 strong,normal,normal,normal,normal
 *       node scripts/cpu-match.mjs 300 strong,normal,normal,normal,normal all 3
 * 始める席で有利・不利が出ないように、強さの並びを試合ごとに回す
 * 勝敗は、点の合計が一番多い人（同点は全員）。強さの比較には、ラウンドごとの点の平均（pointsPerRound）も見る
 */

import Game, { RULES, PLAYERS } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed, rules, rounds }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, rules, rounds });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, seedBase = 1, rules, rounds = 3 }) {
    const count = profiles.length;
    const wins = Array(count).fill(0);
    const result = {
        finished: 0, stuck: 0, steps: [], scores: Array.from({ length: count }, () => []), wins,
        kankei: Array(count).fill(0), kankeiWins: Array(count).fill(0), hands: 0, redeals: 0, rounds: 0
    };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + i, rules, rounds });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        result.rounds += rounds;
        result.steps.push(game.commands.length);
        result.redeals += game.dealNo - rounds;
        game.players.forEach(p => result.scores[slot(p.id)].push(p.score));
        game.winners.forEach(id => { wins[slot(id)] += 1 / game.winners.length; });
        game.events.filter(e => e.type === 'roundEnd').forEach(e => {
            result.hands++;
            e.kankei.forEach(seat => {
                result.kankei[slot(seat)]++;
                if (e.win) result.kankeiWins[slot(seat)]++;
            });
        });
    }
    return result;
}

const RULE_SETS = {
    default: undefined,
    all: Object.fromEntries(Object.keys(RULES).map(key => [key, true])),
    none: Object.fromEntries(Object.keys(RULES).map(key => [key, false]))
};

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 300);
    const profiles = (process.argv[3] ?? 'strong,normal,normal,normal,normal').split(',');
    const ruleSet = process.argv[4] ?? 'default';
    const rounds = Number(process.argv[5] ?? 3);
    const count = profiles.length;
    if (count !== PLAYERS) throw new Error(`強さは${PLAYERS}つ指定します`);
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    if (!(ruleSet in RULE_SETS)) throw new Error(`ルールは ${Object.keys(RULE_SETS).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, rules: RULE_SETS[ruleSet], rounds });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    const sorted = [...r.steps].sort((a, b) => a - b);
    console.log(`${games}試合（${count}人：${profiles.join(' / ')}・ルール ${ruleSet}・${rounds}ラウンド）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・配り直し ${r.redeals}`);
    console.log(`手数 平均 ${avg(r.steps)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）`);
    const kankeiSeats = r.kankei.reduce((s, v) => s + v, 0);
    const kankeiWins = r.kankeiWins.reduce((s, v) => s + v, 0);
    console.log(`関係の勝率 ${(kankeiWins / Math.max(1, kankeiSeats) * 100).toFixed(1)}%（${r.hands}ラウンド）`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）の勝率 ${(r.wins[i] / Math.max(1, r.finished) * 100).toFixed(1)}%・点の平均 ${avg(r.scores[i])}・関係 ${r.kankei[i]}回（勝ち ${(r.kankeiWins[i] / Math.max(1, r.kankei[i]) * 100).toFixed(0)}%）`));
    console.log(`公平なら ${(100 / count).toFixed(1)}%`);
}
