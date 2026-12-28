/**
 * CPU 同士を多数回対戦させて、強さごとの勝率・ラウンドの数・「ウソだ」が当たった率を数える
 * 席の並びは試合ごとにずらす（最初に始める人の有利をならす）
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,...）]
 *   例: node scripts/cpu-match.mjs 200 normal,easy,easy,easy
 * 4つ目に 0 を渡すと、1の目をワイルドにしない。5つ目に spot を渡すと、「ぴったり」を使う
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActor, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed, wild = true, spot = false }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, wild, spot });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActor(game);
        if (seat === null || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break;
        steps++;
    }
    return game;
}

// wins は、渡した強さの並び（席を回す前の位置）ごとの勝ち数。引き分けの分け方を含め、scripts/cpu-strength.mjs が読む形
export function runMatches({ games, profiles, seedBase = 1, wild = true, spot = false }) {
    const names = [...new Set(profiles)];
    const result = { finished: 0, wins: profiles.map(() => 0), byLevel: Object.fromEntries(names.map(n => [n, 0])), seats: Object.fromEntries(names.map(n => [n, 0])), stuck: 0, rounds: [], tries: Object.fromEntries(names.map(n => [n, { made: 0, ok: 0 }])) };
    for (let i = 0; i < games; i++) {
        const shift = i % profiles.length;
        const seated = profiles.map((_, s) => profiles[(s + shift) % profiles.length]);
        seated.forEach(p => { result.seats[p]++; });
        const game = playMatch({ profiles: seated, seed: seedBase + i, wild, spot });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        result.wins[(game.winner + shift) % profiles.length]++;
        result.byLevel[seated[game.winner]]++;
        result.rounds.push(game.round);
        for (const e of game.events) {
            if (e.type === 'reveal' && !e.spot) {
                result.tries[seated[e.challenger]].made++;
                if (!e.bidTrue) result.tries[seated[e.challenger]].ok++;
            }
        }
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 100);
    const profiles = (process.argv[3] ?? 'normal,easy,easy').split(',');
    const wild = process.argv[4] !== '0';
    if (profiles.length < 2 || profiles.length > 5 || profiles.some(p => !PROFILES[p])) throw new Error('2〜5席の強さ（easy・normal・strong・random）');
    const started = Date.now();
    const r = runMatches({ games, profiles, wild, spot: process.argv[5] === 'spot' });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    console.log(`${games}試合（${profiles.join(' / ')}）${Math.round((Date.now() - started) / 1000)}秒・進まなくなった ${r.stuck}・ラウンドの数 平均 ${avg(r.rounds)}`);
    for (const name of Object.keys(r.byLevel)) {
        // 1席あたりの勝率（同じ強さが何席あるかでならす）
        const perSeat = r.byLevel[name] / Math.max(1, r.seats[name]) * 100;
        const t = r.tries[name];
        console.log(`${name}：勝ち ${r.byLevel[name]}（1席あたり ${perSeat.toFixed(1)}%）・「ウソだ」の的中 ${t.ok}/${t.made}`);
    }
}
