// CPU どうしの対戦で、強さの差を測る
// 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [盤] [人数]
import Game from '../public/js/game.js';
import { runCpuStep, normalizeLevel } from '../public/js/cpu-player.js';
import { BOARD_IDS } from '../public/js/boards.js';

export function playMatch({ levels, seed, board = BOARD_IDS[0] }) {
    const game = new Game(levels.map((level, k) => ({ name: `CPU${k + 1}`, isCPU: true, cpuLevel: normalizeLevel(level) })), { seed, board });
    for (let step = 0; step < 200 && !game.isOver(); step++) runCpuStep(game);
    return game;
}

// 盤は指定がなければ、seed ごとに順に使う
function winnersOf(levels, seed, board) {
    const game = playMatch({ levels, seed: 999 + seed, board: board || BOARD_IDS[(seed - 1) % BOARD_IDS.length] });
    return game.isOver() ? game.winners : null;
}

// 強さA の席は1つ、ほかは強さB。同じ seed を、A の席をずらしながら人数の回数だけ打つ（席の有利不利を消す）
// 返す winsA は A が1人で勝った数、draws は勝者なし・A を含む複数の勝ち、stuck は終わらなかった数
export function runMatches({ games, a = 'strong', b = 'normal', seedBase = 1, count = 2, board = '' }) {
    const r = { finished: 0, stuck: 0, winsA: 0, winsB: 0, draws: 0 };
    for (let i = 0; i < games; i++) {
        const k = seedBase - 1 + i;
        const seat = k % count;
        const levels = Array.from({ length: count }, (_, s) => (s === seat ? a : b));
        const winners = winnersOf(levels, 1 + Math.floor(k / count), board);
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
    const [games = '50', a = 'strong', b = 'normal', board = '', count = '2'] = process.argv.slice(2);
    const r = runMatches({ games: Number(games), a, b, board, count: Number(count) });
    console.log(`${a} 対 ${b}：${a} の勝ち ${r.winsA}・${b} の勝ち ${r.winsB}・引き分け ${r.draws}（${r.finished}局。終わらず ${r.stuck}）`);
}
