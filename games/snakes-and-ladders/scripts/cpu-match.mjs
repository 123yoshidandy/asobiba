/**
 * CPU 同士を多数回対戦させて、勝率・平均手番数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random）] [盤（classic,mini）] [ゴールの決まり（exact,bounce,free）] [はじめの券の数（0〜3）]
 *   例: node scripts/cpu-match.mjs 2000 strong,normal classic exact 2   （つよい 対 ふつう）
 * 席の順で有利・不利が出ないように、試合ごとに席の並びを回す。盤・ゴールの決まりを省くと、すべての組み合わせを順に回す。券の数を省くと、既定の枚数
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { BOARD_IDS, GOAL_RULES, DEFAULT_TICKETS } from '../public/js/boards.js';

const MAX_STEPS = 50000;

export function playMatch({ profiles, seed, board, goalRule, tickets = DEFAULT_TICKETS }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, board, goalRule, tickets });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなくなった
        steps++;
    }
    return game;
}

// profiles の席の順は、試合ごとに1つずつ回す（先に手番を行う有利を、全員に均す）。盤とゴールの決まりは、boards / rules を回して使う
export function runMatches({ games, profiles, seedBase = 1, boards = BOARD_IDS, rules = GOAL_RULES, tickets = DEFAULT_TICKETS }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, wins: Array(count).fill(0), turns: [] };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const order = profiles.map((_, k) => (k + shift) % count); // 席 s に座る profiles の番号
        const board = boards[i % boards.length];
        const goalRule = rules[Math.floor(i / boards.length) % rules.length];
        const game = playMatch({ profiles: order.map(k => profiles[k]), seed: seedBase + i, board, goalRule, tickets });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        result.turns.push(game.players[game.winners[0]].turns);
        game.winners.forEach(seat => { result.wins[order[seat]] += 1 / game.winners.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 500);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    const boards = process.argv[4] ? [process.argv[4]] : BOARD_IDS;
    const rules = process.argv[5] ? [process.argv[5]] : GOAL_RULES;
    const tickets = process.argv[6] === undefined ? DEFAULT_TICKETS : Number(process.argv[6]);
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, boards, rules, tickets });
    const pct = (n) => `${(n / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${profiles.join(' / ')}、盤 ${boards.join('・')}、ゴール ${rules.join('・')}、券 ${tickets}枚）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`勝った人の平均手番数 ${(r.turns.reduce((s, v) => s + v, 0) / Math.max(1, r.turns.length)).toFixed(1)}`);
    profiles.forEach((p, i) => console.log(`${i}（${p}）勝率 ${pct(r.wins[i])}`));
}
