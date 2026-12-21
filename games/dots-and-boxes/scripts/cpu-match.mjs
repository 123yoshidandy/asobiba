/**
 * CPU 同士を多数回対戦させて、勝率・手数・1手の考える時間を数える
 * 強さを2つ並べると2人戦、3つなら3人戦、4つなら4人戦。試合ごとに席を回す（どの強さも、どの席・手番も同じだけ受け持つ）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ(,強さ,強さ)] [盤の大きさ 3|4|5] [misere]
 *   例: node scripts/cpu-match.mjs 100 strong,normal 4
 *       node scripts/cpu-match.mjs 100 strong,normal 3 misere   （逆ルール：四角が少ない方の勝ち）
 *       node scripts/cpu-match.mjs 40 strong,normal,normal,normal 5
 * 同点（引き分け）は、同点の全員に 0.5 勝を数える
 */

import Game, { SIZES } from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

export const MAX_PLIES = 200; // これを超えたら「長引いた」として数える（線は最大でも 60 本）

export function playMatch({ profiles, seed, size, misere = false }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, size, ...(misere ? { misere } : {}) });
    let plies = 0;
    let slowest = 0;
    while (!game.isOver() && plies < MAX_PLIES) {
        const started = Date.now();
        if (!runCpuStep(game, game.current, PROFILES[profiles[game.current]])) break; // 進まなかった
        slowest = Math.max(slowest, Date.now() - started);
        plies++;
    }
    return { game, plies, slowest };
}

export function runMatches({ games, profiles, size = 4, seedBase = 1, misere = false }) {
    const n = profiles.length;
    // wins[i]：profiles[i] の勝ち（席を回しても、並べた順で数える。同点は 1/同点の人数 ずつ）
    const result = { wins: profiles.map(() => 0), ties: 0, long: 0, stuck: 0, plies: [], slowest: 0, boxes: profiles.map(() => 0) };
    for (let i = 0; i < games; i++) {
        const shift = i % n;
        // 席 s には profiles[(s + shift) % n] が座る
        const seated = profiles.map((_, s) => profiles[(s + shift) % n]);
        const { game, plies, slowest } = playMatch({ profiles: seated, seed: seedBase + i, size, misere });
        result.slowest = Math.max(result.slowest, slowest);
        if (!game.isOver()) {
            if (plies >= MAX_PLIES) result.long++;
            else result.stuck++;
            continue;
        }
        result.plies.push(plies);
        const winners = game.winners;
        if (winners.length > 1) result.ties++;
        winners.forEach(w => { result.wins[(w + shift) % n] += 1 / winners.length; });
        game.state.scores.forEach((s, seat) => { result.boxes[(seat + shift) % n] += s; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 20);
    const profiles = (process.argv[3] ?? 'normal,easy').split(',');
    const size = Number(process.argv[4] ?? 4);
    const misere = process.argv[5] === 'misere';
    if (profiles.length < 2 || profiles.length > 4 || profiles.some(p => !PROFILES[p])) throw new Error('強さを2〜4つ（easy・normal・strong・random）');
    if (!SIZES.includes(size)) throw new Error('盤の大きさは 3・4・5');
    const started = Date.now();
    const r = runMatches({ games, profiles, size, misere });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    console.log(`${games}試合・${size}×${size}${misere ? '・逆ルール' : ''}（${profiles.join(' 対 ')}）${Math.round((Date.now() - started) / 1000)}秒`);
    console.log(profiles.map((p, i) => `${p}${profiles.length > 2 ? `#${i}` : ''} ${r.wins[i]}勝（四角 平均${(r.boxes[i] / games).toFixed(1)}）`).join('・') + `・同点 ${r.ties}・長引いた ${r.long}・進まなくなった ${r.stuck}`);
    console.log(`手数 平均 ${avg(r.plies)}・1手の考える時間の最長 ${r.slowest}ms`);
}
