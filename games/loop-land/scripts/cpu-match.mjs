/**
 * CPU を同じ盤に3人ずつ混ぜて、3分勝負をくり返す（席は1戦ごとに入れ替える）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ]
 *   勝ち＝終わった時にいちばん広い人の強さ。広さは全員の平均、倒した数は1戦の1人あたり
 */

import { createGame, step, percent, SEATS } from '../public/js/game.js';

// (局数, a, b) のほかに、{ games, a, b, seedBase } でも呼べる（scripts/cpu-strength.mjs が使う）
export function runMatches({ games, a, b, seedBase = 1 }, ...rest) {
    if (typeof arguments[0] === 'number') return series(arguments[0], ...rest);
    const { wins: [winsA, winsB], draws } = series(games, a, b, { from: seedBase - 1 });
    return { winsA, winsB, draws };
}

function series(games, a, b, { from = 0 } = {}) {
    const result = { wins: [0, 0], draws: 0, area: [0, 0], kills: [0, 0], deaths: [0, 0] };
    for (let i = from; i < from + games; i++) {
        const players = Array.from({ length: SEATS }, (_, seat) => ({ isCPU: true, level: (seat + i) % 2 ? b : a }));
        const state = createGame({ seed: i * 7919 + 1, mode: 'timed', players });
        const side = (seat) => (seat + i) % 2;
        while (state.phase === 'play') step(state, (e) => { if (e.type === 'death') result.deaths[side(e.seat)]++; });
        if (state.winner < 0) result.draws++;
        else result.wins[side(state.winner)]++;
        for (const p of state.players) {
            result.area[side(p.seat)] += percent(p.area);
            result.kills[side(p.seat)] += p.kills;
        }
    }
    const per = (values) => values.map(v => v / (games * SEATS / 2));
    return { ...result, area: per(result.area), kills: per(result.kills), deaths: per(result.deaths) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 30);
    const [a, b] = (process.argv[3] ?? 'strong,normal').split(',');
    const r = runMatches(games, a, b);
    const pair = (v) => `${v[0].toFixed(1)}/${v[1].toFixed(1)}`;
    console.log(`${games}戦 ${a} ${r.wins[0]}勝・${b} ${r.wins[1]}勝・引き分け ${r.draws}・広さ% ${pair(r.area)}・倒した ${pair(r.kills)}・やられた ${pair(r.deaths)}`);
}
