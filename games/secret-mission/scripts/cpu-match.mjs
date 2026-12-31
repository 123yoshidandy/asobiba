// CPU どうしを対局させて、陣営の勝率を測る。使い方: node scripts/cpu-match.mjs [局数] [人数] [味方の強さ] [裏切り者の強さ]
import { fileURLToPath } from 'node:url';
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

// scripts/cpu-strength.mjs が使う。7人。1局ごとに、味方の側と裏切り者の側の強さを入れ替える
export function runMatches({ games, a, b, seedBase = 1 }) {
    const r = { winsA: 0, winsB: 0, draws: 0, stuck: 0 };
    for (let seed = seedBase; seed < seedBase + games; seed++) {
        const aIsGood = seed % 2 === 1;
        const game = new Game(Array.from({ length: 7 }, (_, i) => ({ name: `P${i}`, isCPU: true })), { seed });
        for (let step = 0; step < 2000 && !game.isOver(); step++) {
            const seat = game.actors()[0];
            runCpuStep(game, seat, game.spy[seat] === aIsGood ? b : a);
        }
        if (!game.isOver()) r.stuck++;
        else if (!game.spiesWin === aIsGood) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const [games = 200, count = 7, good = 'strong', bad = 'normal'] = process.argv.slice(2);
    let wins = 0;
    let commands = 0;
    for (let seed = 1; seed <= Number(games); seed++) {
        const game = new Game(Array.from({ length: Number(count) }, (_, i) => ({ name: `P${i}`, isCPU: true })), { seed });
        while (!game.isOver()) {
            const seat = game.actors()[0];
            runCpuStep(game, seat, game.spy[seat] ? bad : good);
        }
        commands += game.commands.length;
        if (!game.spiesWin) wins++;
    }
    console.log(`${games}局 ${count}人、味方=${good} 裏切り者=${bad}：味方の勝率 ${(wins / games * 100).toFixed(1)}%、1局 ${Math.round(commands / games)}手`);
}
