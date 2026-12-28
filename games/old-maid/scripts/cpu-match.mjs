/**
 * CPU 同士を多数回対戦させて、負け（ババ・ジジが残る）の割合・順位の平均・手数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を2〜5つ）] [baba|jiji]
 *   例: node scripts/cpu-match.mjs 2000 strong,normal,normal,normal
 * 引く相手は席の並びで決まるので、席による有利・不利がないように、強さの並びを試合ごとに回す
 * 運の要素が大きいので、差は小さい。公平なら、負けの割合は 1 ÷ 人数
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 5000;

export function playMatch({ profiles, seed, mode = 'baba' }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, mode });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, mode = 'baba', seedBase = 1 }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, draws: 0, drawCounts: [], losses: Array(count).fill(0), firsts: Array(count).fill(0), places: Array.from({ length: count }, () => []) };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + i, mode });
        if (!game.isOver() || game.loser === null) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        result.drawCounts.push(game.commands.filter(c => c.command.type === 'draw').length);
        result.losses[slot(game.loser)]++;
        result.firsts[slot(game.finished[0])]++;
        game.players.forEach(p => result.places[slot(p.id)].push(p.id === game.loser ? count : game.finished.indexOf(p.id) + 1));
    }
    // 負けが決まるゲームは、負けなかった人で1局の1勝を分ける。wins は、渡した強さの並びごと（scripts/cpu-strength.mjs が読む形）
    result.wins = result.losses.map(lost => (result.finished - lost) / (result.losses.length - 1));
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 1000);
    const profiles = (process.argv[3] ?? 'strong,normal,normal,normal').split(',');
    const mode = process.argv[4] === 'jiji' ? 'jiji' : 'baba';
    const count = profiles.length;
    if (count < 2 || count > 5) throw new Error('強さは2〜5つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, mode });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(2);
    const rate = (n) => `${(n / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    const sorted = [...r.drawCounts].sort((a, b) => a - b);
    console.log(`${games}試合（${mode === 'jiji' ? 'ジジ抜き' : 'ババ抜き'}・${count}人：${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`引いた回数 平均 ${avg(r.drawCounts)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）`);
    console.log(`公平なら、負け ${(100 / count).toFixed(1)}%・順位の平均 ${((count + 1) / 2).toFixed(2)}`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）負け ${rate(r.losses[i])}・1位 ${rate(r.firsts[i])}・順位の平均 ${avg(r.places[i])}`));
    if (r.stuck > 0) process.exitCode = 1;
}
