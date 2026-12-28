// CPU 同士の対戦で、強さの差を確かめる
//   node scripts/cpu-match.mjs [対局数] [強さA] [強さB]
import { createGame } from '../public/js/game.js';
import { advance, createBrain } from '../public/js/driver.js';

const MAX_FRAMES = 60 * 600; // 10分で打ち切り、引き分けにする

export function playMatch({ levels, seed }) {
    const match = createGame(999 + seed, 'cpu', 'normal');
    const brains = levels.map((level, seat) => createBrain(level, seat));
    while (match.phase !== 'over' && match.frame < MAX_FRAMES) advance(match, brains);
    return match;
}

function winnersOf(levels, seed) {
    const { winner } = playMatch({ levels, seed });
    return winner === null || winner === -1 ? [] : [winner];
}

// 強さA の席は1つ、ほかは強さB。同じ seed を、A の席をずらしながら人数の回数だけ打つ（席の有利不利を消す）
// 返す winsA は A が1人で勝った数、draws は勝者なし・A を含む複数の勝ち、stuck は終わらなかった数
export function runMatches({ games, a = 'strong', b = 'normal', seedBase = 1 }) {
    const count = 2;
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
    const games = Number(process.argv[2] ?? 20);
    const a = process.argv[3] ?? 'strong';
    const b = process.argv[4] ?? 'normal';
    const r = runMatches({ games, a, b });
    console.log(`${a} 対 ${b}：${a} の勝ち ${r.winsA}・${b} の勝ち ${r.winsB}・引き分け ${r.draws}（${r.finished}局。終わらず ${r.stuck}）`);
}
