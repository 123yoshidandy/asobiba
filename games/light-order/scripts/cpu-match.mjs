/**
 * CPU の強さどうしで勝率を測る
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB]（指定しなければ、つよい対ふつう・ふつう対やさしいを2000試合ずつ）
 */
import { planCpu } from '../public/js/cpu-player.js';

// 2人とも失敗が残ったまま、順番が24個に届いたら引き分け
export function playMatch({ levels, seed }) {
    const lives = [2, 2];
    const seq = [0, 1, 2];
    for (let turns = 0; lives[0] > 0 && lives[1] > 0 && seq.length < 24; turns++) {
        const plan = planCpu({ seed, turns, level: levels[turns % 2], panels: 4 }, seq);
        if (plan.miss) lives[turns % 2]--;
        else seq.push(plan.taps[plan.taps.length - 1]);
    }
    return { lives };
}

function winnersOf(levels, seed) {
    const { lives } = playMatch({ levels, seed });
    return [0, 1].filter(s => lives[s] > 0).length === 1 ? [lives[0] > 0 ? 0 : 1] : [];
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
    const [games = '2000', a, b] = process.argv.slice(2);
    for (const [x, y] of a ? [[a, b ?? 'normal']] : [['strong', 'normal'], ['normal', 'easy']]) {
        const r = runMatches({ games: Number(games), a: x, b: y });
        console.log(`${x} 対 ${y}：${x} の勝ち ${r.winsA}・${y} の勝ち ${r.winsB}・引き分け ${r.draws}（${r.finished}局）`);
    }
}
