/**
 * CPU 同士を多数回対戦させて、勝ちの割合・手数を数える（戦略モード。基本モードは運だけなので、強さの差は出ない）
 * 使い方: node scripts/cpu-match.mjs [試合数] [2人の強さ（easy,normal,strong,random）] [strategy|basic]
 *   例: node scripts/cpu-match.mjs 2000 strong,normal
 * 席による有利・不利はないが、偏りが出ないように、強さの並びを試合ごとに入れ替える
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 5000;

export function playMatch({ profiles, seed, mode = 'strategy' }) {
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
export function runMatches({ games, profiles, mode = 'strategy', seedBase = 1 }) {
    const result = { finished: 0, stuck: 0, rounds: [], wins: [0, 0], draws: 0, knockouts: 0, cards: [0, 0] };
    for (let i = 0; i < games; i++) {
        const shift = i % 2;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % 2]);
        const game = playMatch({ profiles: seated, seed: seedBase + i, mode });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % 2;
        result.finished++;
        result.rounds.push(game.rounds);
        if (game.reason === 'out') result.knockouts++;
        if (game.winners.length === 2) result.draws++;
        else result.wins[slot(game.winners[0])]++;
        game.players.forEach(p => { result.cards[slot(p.id)] += p.hand.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 1000);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    const mode = process.argv[4] === 'basic' ? 'basic' : 'strategy';
    if (profiles.length !== 2) throw new Error('強さは2つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, mode });
    const rate = (n) => `${(n / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    const sorted = [...r.rounds].sort((a, b) => a - b);
    console.log(`${games}試合（${mode === 'basic' ? '基本' : '戦略'}モード：${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`開いた回数 平均 ${(r.rounds.reduce((s, v) => s + v, 0) / Math.max(1, r.finished)).toFixed(1)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）・手札がなくなって終わった ${rate(r.knockouts)}`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）勝ち ${rate(r.wins[i])}・終わりの札の平均 ${(r.cards[i] / Math.max(1, r.finished)).toFixed(1)}枚`));
    console.log(`引き分け ${rate(r.draws)}`);
    if (r.stuck > 0) process.exitCode = 1;
}
