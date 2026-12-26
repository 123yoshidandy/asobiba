/**
 * CPU 同士を多数回対戦させて、強さごとの勝率・決着のしかた・進まなくなった試合を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [最初のシード] [決まりの版（省くと2）]
 *   強さの組（やさしい・ふつう・つよい）ごとに、先手と後手を入れ替えて半分ずつ遊ぶ
 *         node scripts/cpu-match.mjs gym [相手の番号（カンマ区切り。省くと全員）] [試合数（省くと600）] [最初のシード]
 *   ジムめぐりの相手ごとの勝率。自分の側は、シードごとに「つよい」が選ぶいろいろな編成で、どちらも1手読み（README の難しさの表）
 */

import Game from '../public/js/game.js';
import { GYMS, gymById, starsOf } from '../public/js/gym.js';
import { RULES_VERSION } from '../public/js/data.js';
import { chooseCommand, bestAction, searchAction, LEVELS, LEVEL_NAMES } from '../public/js/cpu-player.js';

const MAX_STEPS = 2000;

// levels[seat] の強さで、終局まで打つ
export function playMatch({ levels, seed, first = 0, rules = 1 }) {
    const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, first, rules });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = game.actors()[0];
        const command = chooseCommand(game, seat, levels[seat]);
        if (!command || !game.applyCommand(seat, command)) break;
        steps++;
    }
    return game;
}

// a と b の強さで games 試合。a の勝ち・負け・引き分けと、KO・判定の数、進まなくなった数
export function runMatches({ a, b, games, seedBase = 1, rules = 1 }) {
    const r = { wins: 0, losses: 0, draws: 0, ko: 0, time: 0, stuck: 0, rounds: 0 };
    for (let n = 0; n < games; n++) {
        const aSeat = n % 2;
        const levels = aSeat === 0 ? [a, b] : [b, a];
        const game = playMatch({ levels, seed: seedBase + Math.floor(n / 2), first: 0, rules });
        if (!game.isOver()) {
            r.stuck++;
            continue;
        }
        const w = game.result.winner;
        if (w === null) r.draws++;
        else if (w === aSeat) r.wins++;
        else r.losses++;
        r[game.result.reason]++;
        r.rounds += game.round;
    }
    return r;
}

// ジムめぐりの相手と games 試合。win は勝率、keep・fast は勝った試合のうち星の条件を満たした割合
// team を渡すと、その編成（技・持ち物・戦術ルール）で挑む
export function measureGym(gym, { games = 600, seedBase = 910000, team = null } = {}) {
    let wins = 0, keep = 0, fast = 0;
    for (let n = 0; n < games; n++) {
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: seedBase + n, first: 0, level: gym.level, rules: RULES_VERSION, map: gym.map, gym: gym.id });
        const send = (seat, command) => {
            if (!game.applyCommand(seat, command)) throw new Error(`${gym.id} ${game.lastError}`);
        };
        send(0, team ? { type: 'team', team: structuredClone(team) } : chooseCommand(game, 0, 'strong'));
        send(1, { type: 'team', team: structuredClone(gym.team) });
        for (let i = 0; i < MAX_STEPS && !game.isOver(); i++) {
            const seat = game.actors()[0];
            send(seat, chooseCommand(game, seat, seat === 0 ? 'strong' : gym.level));
        }
        const stars = starsOf(gym, game.result, game.round);
        if (stars & 1) wins++;
        if (stars & 2) keep++;
        if (stars & 4) fast++;
    }
    return { win: wins / games, keep: wins ? keep / wins : 0, fast: wins ? fast / wins : 0, games };
}

// 版3の「つよい」（相手の返しまで読む）と、1手だけを見る考え方の対戦。先手後手と席を4局で一巡させる
export function compareSearch({ games, seedBase = 1, candidates }) {
    let wins = 0;
    const times = [];
    for (let k = 0; k < games; k++) {
        const me = k % 2;
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: seedBase + (k >> 2), rules: 3, first: (k >> 1) % 2 });
        while (!game.isOver()) {
            const seat = game.actors()[0];
            let command;
            if (game.phase === 'setup') command = chooseCommand(game, seat, 'strong');
            else if (seat === me) {
                const t = performance.now();
                command = searchAction(game, seat, candidates) ?? { type: 'end' };
                times.push(performance.now() - t);
            } else command = bestAction(game, seat) ?? { type: 'end' };
            if (!game.applyCommand(seat, command)) throw new Error(game.lastError);
        }
        wins += game.result.winner === me ? 1 : game.result.winner === null ? 0.5 : 0;
    }
    times.sort((a, b) => a - b);
    const at = (rate) => times[Math.min(times.length - 1, Math.floor(times.length * rate))];
    return { rate: wins / games, games, median: at(0.5), p90: at(0.9), max: at(1) };
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'search') {
    const r = compareSearch({ games: Number(process.argv[3] ?? 400), seedBase: Number(process.argv[4] ?? 1), candidates: process.argv[5] ? Number(process.argv[5]) : undefined });
    console.log(`先を読む つよい 対 1手だけ：勝率 ${(r.rate * 100).toFixed(1)}%（${r.games} 戦）`);
    console.log(`1手の時間 ms：中央 ${r.median.toFixed(1)}・90% ${r.p90.toFixed(1)}・最大 ${r.max.toFixed(1)}`);
} else if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'gym') {
    const ids = process.argv[3] && process.argv[3] !== 'all' ? process.argv[3].split(',') : GYMS.map(g => g.id);
    const options = { games: Number(process.argv[4] ?? 600), seedBase: Number(process.argv[5] ?? 910000) };
    const percent = (v) => `${Math.round(v * 100)}%`;
    for (const id of ids) {
        const gym = gymById(id);
        const r = measureGym(gym, options);
        console.log(`${id} ${gym.name}：勝率 ${percent(r.win)}（${r.games}戦）・勝った中で、残す星 ${percent(r.keep)}・ターンの星 ${percent(r.fast)}`);
    }
} else if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 40);
    const seedBase = Number(process.argv[3] ?? 1);
    const rules = Number(process.argv[4] ?? 3);
    const pairs = [['normal', 'easy'], ['strong', 'easy'], ['strong', 'normal'], ['strong', 'strong']];
    let stuck = 0;
    for (const [a, b] of pairs) {
        const started = Date.now();
        const r = runMatches({ a, b, games, seedBase, rules });
        stuck += r.stuck;
        const done = games - r.stuck;
        console.log(`${LEVEL_NAMES[a]} 対 ${LEVEL_NAMES[b]}・${games}試合（${((Date.now() - started) / 1000).toFixed(1)}秒）`
            + `：${r.wins}勝 ${r.losses}敗 ${r.draws}分（勝率 ${(100 * r.wins / Math.max(1, done)).toFixed(0)}%）`
            + ` KO ${r.ko}・判定 ${r.time}・平均 ${(r.rounds / Math.max(1, done)).toFixed(1)}ターン${r.stuck ? `・進まなくなった ${r.stuck}` : ''}`);
    }
    if (stuck) process.exitCode = 1;
    console.log(`強さ：${LEVELS.map(l => LEVEL_NAMES[l]).join(' < ')}`);
}
