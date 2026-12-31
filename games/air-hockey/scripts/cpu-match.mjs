/**
 * CPU 同士の対戦（決定的な物理でシミュレーション）で、強さの差を測る
 * 使い方: node scripts/cpu-match.mjs [試合数=30]
 * 席を入れ替えて同じ数だけ戦う。1試合の上限は 20 分（72000 フレーム）。終わらなければ stall とする
 */
import { createGame, step } from '../public/js/game.js';

const MAX_FRAMES = 72000;

export function play(levelA, levelB, seed, points = 7) {
    // 席0=A、席1=B
    const game = createGame([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, points, level: 'normal' });
    const levels = [levelA, levelB];
    game.players.forEach((p, i) => { p.level = levels[i]; });
    while (game.phase !== 'over' && game.frame < MAX_FRAMES) step(game);
    return { winner: game.winner, frames: game.frame, scores: [...game.scores] };
}

// scripts/cpu-strength.mjs が使う。1局ごとに席を入れ替える
export function runMatches({ games, a, b, seedBase = 1 }) {
    const r = { winsA: 0, winsB: 0, draws: 0, stuck: 0 };
    for (let seed = seedBase; seed < seedBase + games; seed++) {
        const swap = seed % 2 === 0;
        const { winner } = play(swap ? b : a, swap ? a : b, seed);
        if (winner === null) { r.stuck++; continue; }
        if ((winner === 0) !== swap) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const n = Number(process.argv[2] ?? 30);
    const pairs = [['normal', 'easy'], ['strong', 'normal'], ['strong', 'easy']];
    for (const [hi, lo] of pairs) {
        let wins = 0; let stalled = 0; let frames = 0;
        for (let i = 0; i < n; i++) {
            const a = play(hi, lo, 1000 + i);
            const b = play(lo, hi, 5000 + i);
            if (a.winner === 0) wins++;
            if (b.winner === 1) wins++;
            if (a.winner === null) stalled++;
            if (b.winner === null) stalled++;
            frames += a.frames + b.frames;
        }
        console.log(`${hi} vs ${lo}: ${wins}/${2 * n} 勝（${(wins / (2 * n) * 100).toFixed(0)}%）停滞 ${stalled}・平均 ${(frames / (2 * n) / 60).toFixed(0)} 秒`);
    }
}
