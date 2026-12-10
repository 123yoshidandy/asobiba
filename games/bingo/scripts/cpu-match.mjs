/**
 * CPU 同士を多数回対戦させて、勝率・平均の玉の数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong）] [形（line,corners,blackout）] [カードの枚数（1〜4）]
 *   例: node scripts/cpu-match.mjs 2000 strong,easy line 2   （つよい 対 やさしい）
 * 運のゲームなので、強さの差は小さい（印を見逃さない・すぐ宣言する・お手つきをしない）。同着は、勝った人で等分して数える
 * 形・枚数を省くと、3つの形と1〜4枚を順に回す。ゲームの時計は進めず、CPU の予定の時刻まで一気に進める
 */

import Game from '../public/js/game.js';
import { runUntil, PROFILES } from '../public/js/cpu-player.js';
import { MODES } from '../public/js/card.js';

export function playMatch({ profiles, seed, mode, cards }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, mode, cards });
    const levels = profiles;
    let steps = 0;
    while (!game.isOver() && steps < 3000) {
        if (runUntil(game, Infinity, 1, levels) === 0) break; // 進まなくなった
        steps++;
    }
    return game;
}

// 試合ごとに席の並びを回す（席の順の有利・不利を均す）
export function runMatches({ games, profiles, seedBase = 1, modes = MODES, cardCounts = [1, 2, 3, 4] }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, noWinner: 0, fouls: 0, wins: Array(count).fill(0), draws: [] };
    for (let i = 0; i < games; i++) {
        const order = profiles.map((_, k) => (k + i) % count);          // 席 s に座る profiles の番号
        const mode = modes[i % modes.length];
        const cards = cardCounts[Math.floor(i / modes.length) % cardCounts.length];
        const game = playMatch({ profiles: order.map(k => profiles[k]), seed: seedBase + i, mode, cards });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        result.fouls += game.players.filter(p => p.fouled).length;
        if (game.winners.length === 0) {
            result.noWinner++;
            continue;
        }
        result.draws.push(game.called.length);
        game.winners.forEach(seat => { result.wins[order[seat]] += 1 / game.winners.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 500);
    const profiles = (process.argv[3] ?? 'strong,normal,easy').split(',');
    const modes = process.argv[4] ? [process.argv[4]] : MODES;
    const cardCounts = process.argv[5] ? [Number(process.argv[5])] : [1, 2, 3, 4];
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, modes, cardCounts });
    const pct = (n) => `${(n / Math.max(1, r.finished - r.noWinner) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${profiles.join(' / ')}、形 ${modes.join('・')}、カード ${cardCounts.join('・')}枚）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・勝者なし ${r.noWinner}・お手つき ${r.fouls}回`);
    console.log(`勝ったときの平均の玉の数 ${(r.draws.reduce((s, v) => s + v, 0) / Math.max(1, r.draws.length)).toFixed(1)}`);
    profiles.forEach((p, i) => console.log(`${i}（${p}）勝率 ${pct(r.wins[i])}`));
}
