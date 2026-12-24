// CPU の強さを、成功率で比べる。席0は「つよい」、席1を各強さにして遊ぶ
// 使い方: node scripts/cpu-match.mjs [局数]
import Game from '../public/js/game.js';
import { PROFILES, runCpuStep } from '../public/js/cpu-player.js';

const games = Number(process.argv[2]) || 200;
for (const tokens of ['11', '13', '15']) {
    for (const [level, profile] of Object.entries(PROFILES)) {
        const total = { win: 0, assassin: 0, timeout: 0 };
        let found = 0;
        for (let seed = 1; seed <= games; seed++) {
            const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed, tokens });
            while (!game.isOver()) {
                const seat = game.actor();
                if (!runCpuStep(game, seat, seat ? profile : PROFILES.strong)) throw new Error(`${seed}: ${game.lastError}`);
            }
            total[game.result]++;
            found += game.foundCount();
        }
        const rate = (n) => `${Math.round((n / games) * 100)}%`;
        console.log(`手数${tokens} 相棒=${level}: 成功 ${rate(total.win)}・危険 ${rate(total.assassin)}・手数切れ ${rate(total.timeout)}・平均 ${(found / games).toFixed(1)} 枚`);
    }
}
