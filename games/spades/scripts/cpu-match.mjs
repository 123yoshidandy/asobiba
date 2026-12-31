/**
 * CPU 同士を多数回対戦させて、組ごとの勝率・点・ラウンドの数・終わり方を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [組の強さ（easy,normal,strong,random を2つ。または席ごとに4つ）] [目標点]
 *   例: node scripts/cpu-match.mjs 300 strong,normal
 * 向かい合う席が組。席による有利・不利がないように、試合ごとに組の席を入れ替える
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

// profiles：4席の強さ
export function playMatch({ profiles, seed, target }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, target });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
    }
    return game;
}

// teams：2組の強さ [A, B]（または4席ぶん）。結果は A・B ごとに数える
// a・b（強さ）を渡すと、teams の代わりに [a, b] の2組で打ち、winsA・winsB も返す（scripts/cpu-strength.mjs が使う）
export function runMatches({ games, a, b, teams = [a, b], seedBase = 1, target = 500 }) {
    const wins = [0, 0];
    const result = { finished: 0, stuck: 0, rounds: [], scores: [[], []], wins, draws: 0 };
    for (let i = 0; i < games; i++) {
        const flip = i % 2; // 奇数試合は、組の席を入れ替える
        const profiles = teams.length === 4
            ? teams.map((_, seat) => teams[(seat + flip) % 4])
            : [0, 1, 2, 3].map(seat => teams[(seat + flip) % 2]);
        const game = playMatch({ profiles, seed: seedBase + i, target });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        result.rounds.push(game.round);
        const slot = (team) => (team + flip) % 2; // 席の組 → A・B
        game.teams.forEach((t, team) => result.scores[slot(team)].push(t.score));
        if (game.winners.length === 4) result.draws++;
        else wins[slot(game.winners[0] % 2)]++;
    }
    return a && b ? { ...result, winsA: wins[0], winsB: wins[1] } : result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 300);
    const teams = (process.argv[3] ?? 'normal,normal').split(',');
    const target = Number(process.argv[4] ?? 500);
    if (teams.length !== 2 && teams.length !== 4) throw new Error('強さは組ごとに2つ（席ごとなら4つ）指定します');
    if (teams.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, teams, target });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    const sorted = [...r.rounds].sort((a, b) => a - b);
    console.log(`${games}試合（目標${target}点・${teams.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・引き分け ${r.draws}`);
    console.log(`ラウンドの数 平均 ${avg(r.rounds)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）`);
    ['A', 'B'].forEach((label, i) => console.log(`${label}組（${teams.length === 2 ? teams[i] : teams.filter((_, s) => s % 2 === i).join('・')}）の勝率 ${(r.wins[i] / Math.max(1, r.finished) * 100).toFixed(1)}%・点の平均 ${avg(r.scores[i])}`));
}
