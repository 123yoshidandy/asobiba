/**
 * CPU だけの卓で遊ばせて、席ごとの強さの勝率を数える（時間は、待ちが短い順に進める）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB]
 */

import Game from '../public/js/game.js';
import { cpuNext, runCpuStep, PROFILES } from '../public/js/cpu-player.js';

// levels[i] が席 i の強さ
export function playMatch({ levels, seed, handSize = 5 }) {
    const game = new Game(levels.map((_, i) => ({ name: `CPU${i + 1}`, isCPU: true })), { seed, handSize });
    let now = 0;
    let since = 0;
    for (let i = 0; i < 2000 && !game.isOver(); i++) {
        const next = levels.map((level, seat) => ({ seat, profile: PROFILES[level] }))
            .map((entry) => {
                const only = { ...game.players[entry.seat] };
                const found = cpuNext(Object.assign(Object.create(game), { players: [only] }), entry.profile);
                return found && { ...entry, at: since + found.wait };
            })
            .filter(Boolean)
            .sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        now = Math.max(now, next.at);
        const field = game.fieldId;
        runCpuStep(game, next.seat, next.profile);
        if (game.fieldId !== field) since = now;
    }
    return game;
}

// 2人で、席を入れ替えながら戦わせる
// seedBase は開始番号（1なら最初から）。続きの番号を渡すと、その先の対局を打つ
export function runMatches({ games = 200, a = 'strong', b = 'normal', handSize = 5, seedBase = 1 } = {}) {
    let wins = 0;
    let draws = 0;
    let stuck = 0;
    for (let i = 0; i < games; i++) {
        const k = seedBase - 1 + i;
        const swap = k % 2 === 1;
        const game = playMatch({ levels: swap ? [b, a] : [a, b], seed: 1000 + k, handSize });
        if (!game.isOver()) stuck++;
        else if (game.winners.length > 1) draws++;
        else if (game.winners[0] === (swap ? 1 : 0)) wins++;
    }
    return { a, b, games, win: +(wins / games).toFixed(3), draws, stuck, winsA: wins, winsB: games - wins - draws - stuck, finished: games - stuck };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [games = 200, a, b] = process.argv.slice(2);
    const pairs = a ? [[a, b]] : [['strong', 'normal'], ['normal', 'easy']];
    for (const [x, y] of pairs) console.log(runMatches({ games: Number(games), a: x, b: y }));
}
