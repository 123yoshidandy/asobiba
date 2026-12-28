/**
 * CPU 同士の対戦で強さを比べる（強さA の席は1つ。ほかは強さB。席は毎回ずらす）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [人数]
 */
import Game from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ levels, seed }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true })), { seed });
    for (let i = 0; i < 3000 && !game.isOver(); i++) {
        if (!runCpuStep(game, PROFILES[levels[game.current]])) break;
    }
    return game;
}

function winnersOf(levels, seed) {
    const game = playMatch({ levels, seed });
    if (!game.isOver()) return null;
    return game.winner === null ? [] : [game.winner];
}

// 強さA の席は1つ、ほかは強さB。同じ seed を、A の席をずらしながら人数の回数だけ打つ（席の有利不利を消す）
// 返す winsA は A が1人で勝った数、draws は勝者なし・A を含む複数の勝ち、stuck は終わらなかった数
export function runMatches({ games, a = 'strong', b = 'normal', seedBase = 1, count = 2 }) {
    const r = { finished: 0, stuck: 0, winsA: 0, winsB: 0, draws: 0 };
    for (let i = 0; i < games; i++) {
        const k = seedBase - 1 + i;
        const seat = k % count;
        const levels = Array.from({ length: count }, (_, s) => (s === seat ? a : b));
        const winners = winnersOf(levels, 1 + Math.floor(k / count));
        if (winners === null) {
            r.stuck++;
            continue;
        }
        r.finished++;
        if (winners.length === 1 && winners[0] === seat) r.winsA++;
        else if (!winners.length || winners.includes(seat)) r.draws++;
        else r.winsB++;
    }
    return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 100);
    const a = process.argv[3] ?? 'strong';
    const b = process.argv[4] ?? 'normal';
    const count = Number(process.argv[5] ?? 2);
    const r = runMatches({ games, a, b, count });
    console.log(`${a} 対 ${b}：${a} の勝ち ${r.winsA}・${b} の勝ち ${r.winsB}・引き分け ${r.draws}（${r.finished}局。終わらず ${r.stuck}）`);
}
