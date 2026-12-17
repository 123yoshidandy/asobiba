/**
 * CPU 同士を多数回対戦させて、勝率・得点・宣言の様子（ビッドした回数・勝ち・ハンド・ヌル）を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を3つ）] [1試合のゲーム数]
 *   例: node scripts/cpu-match.mjs 100 strong,normal,normal 12
 * 配る順と先手は席の並びで決まるので、席による有利・不利がないように、強さの並びを試合ごとに回す
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed, rounds = 6 }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, rounds });
    let steps = 0;
    let seen = 0;
    game.roundEnds = [];
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
        // イベントは古いものから捨てられるので、ゲームの終わりをここで拾う
        game.events.filter(e => e.seq > seen).forEach(e => { seen = e.seq; if (e.type === 'roundEnd') game.roundEnds.push(e); });
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, rounds = 6, seedBase = 1 }) {
    const count = profiles.length;
    const wins = Array(count).fill(0);
    const result = {
        finished: 0, stuck: 0, scores: Array.from({ length: count }, () => []), wins,
        declared: Array(count).fill(0), declWon: Array(count).fill(0), hands: Array(count).fill(0), nulls: Array(count).fill(0), overbid: Array(count).fill(0),
        allPass: 0, deals: 0
    };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + i, rounds });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        game.players.forEach(p => result.scores[slot(p.id)].push(p.score));
        game.winners.forEach(id => { wins[slot(id)] += 1 / game.winners.length; });
        game.roundEnds.forEach(e => {
            result.deals++;
            if (e.allPass) { result.allPass++; return; }
            const s = slot(e.declarer);
            result.declared[s]++;
            if (e.result.won) result.declWon[s]++;
            if (e.isHand) result.hands[s]++;
            if (e.game === 'N') result.nulls[s]++;
            if (e.result.overbid) result.overbid[s]++;
        });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 100);
    const profiles = (process.argv[3] ?? 'normal,normal,normal').split(',');
    const rounds = Number(process.argv[4] ?? 6);
    const count = profiles.length;
    if (count !== 3) throw new Error('強さは3つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, rounds });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    console.log(`${games}試合（${count}人：${profiles.join(' / ')}・1試合 ${rounds}ゲーム）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・全員パスで流れた ${r.allPass}/${r.deals}ゲーム`);
    profiles.forEach((p, i) => {
        const perDeal = r.scores[i].reduce((s, v) => s + v, 0) / Math.max(1, r.finished * rounds);
        console.log(`${i + 1}番目（${p}）勝率 ${(r.wins[i] / Math.max(1, r.finished) * 100).toFixed(1)}%・1ゲームの平均 ${perDeal.toFixed(1)}点・宣言 ${r.declared[i]}回（勝ち ${r.declWon[i]}・ハンド ${r.hands[i]}・ヌル ${r.nulls[i]}・過大ビッド ${r.overbid[i]}）`);
    });
}
