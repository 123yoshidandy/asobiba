/**
 * CPU 同士を多数回対戦させて、勝率・平均の巡数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random）] [設定（例: misere,limit=3,piles=4,random）]
 *   例: node scripts/cpu-match.mjs 1000 strong,normal           （つよい 対 ふつう。3・4・5 のふつうのニム）
 *       node scripts/cpu-match.mjs 1000 strong,normal misere,random,piles=4
 * 先手の有利（ニムは、並びで先手か後手のどちらかが必ず勝てる）を均すため、試合ごとに席の並びを回す
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 2000;

export function playMatch({ profiles, seed, options = {} }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, ...options });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなくなった
        steps++;
    }
    return game;
}

// profiles の席の順は、試合ごとに1つずつ回す（先に手番を行う有利を、全員に均す）
export function runMatches({ games, profiles, seedBase = 1, options = {} }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, wins: Array(count).fill(0), rounds: [] };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const order = profiles.map((_, k) => (k + shift) % count); // 席 s に座る profiles の番号
        const game = playMatch({ profiles: order.map(k => profiles[k]), seed: seedBase + i, options });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        result.rounds.push(game.round);
        game.winners.forEach(seat => { result.wins[order[seat]] += 1 / game.winners.length; });
    }
    return result;
}

// 'misere,limit=3,piles=4,random' → { rule: 'misere', limit: 3, piles: 4, layout: 'random' }
export function parseOptions(text = '') {
    const options = {};
    text.split(',').filter(Boolean).forEach(item => {
        if (item === 'misere') options.rule = 'misere';
        else if (item === 'random') options.layout = 'random';
        else {
            const [key, value] = item.split('=');
            if (!['piles', 'limit', 'maxStones'].includes(key) || !Number.isFinite(Number(value))) throw new Error(`設定が読めません: ${item}`);
            options[key] = Number(value);
        }
    });
    return options;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 500);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    const options = parseOptions(process.argv[4]);
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, options });
    const pct = (n) => `${(n / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${profiles.join(' / ')}・${JSON.stringify(options)}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    const rounds = r.rounds.reduce((s, v) => s + v, 0) / Math.max(1, r.rounds.length);
    console.log(`平均 ${rounds.toFixed(1)} 巡で終わる`);
    profiles.forEach((p, i) => console.log(`${i}（${p}）勝率 ${pct(r.wins[i])}`));
}
