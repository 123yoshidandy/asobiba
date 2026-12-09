// ソルバーと問題の作り方の測定
//   node scripts/solver-bench.mjs [始めのシード] [問題の数]
import { createGame, generate, applyCommand, LAYOUT_IDS } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';

const first = Number(process.argv[2] ?? 1);
const count = Number(process.argv[3] ?? 100);

for (const layout of LAYOUT_IDS) {
    let generated = 0;
    let solved = 0;
    let nodes = 0;
    let worstMs = 0;
    let generateMs = 0;
    for (let seed = first; seed < first + count; seed++) {
        let t = performance.now();
        const { solution } = generate(seed, layout);
        generateMs += performance.now() - t;
        const game = createGame({ seed, layout });
        for (const [a, b] of solution) applyCommand(game, { type: 'remove', a, b });
        if (game.won) generated++;
        const fresh = createGame({ seed, layout });
        t = performance.now();
        const result = solve(fresh);
        worstMs = Math.max(worstMs, performance.now() - t);
        if (result.status === 'solved') solved++;
        nodes += result.nodes;
    }
    console.log(`${layout}: 作った順で消し切れた ${generated}/${count}・ソルバーで解けた ${solved}/${count}・作る平均 ${(generateMs / count).toFixed(1)}ms・調べた局面の平均 ${(nodes / count).toFixed(0)}・解く最長 ${worstMs.toFixed(0)}ms`);
}
