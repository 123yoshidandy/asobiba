/**
 * ヒントの強さを測る（ヒントの手だけで遊んだときと、でたらめに遊んだときを比べる）
 *   node scripts/hint-bench.mjs [ゲーム数（既定 6）] [深さ（既定 2）]
 * 難しさごとに、目標に届いた割合・最大のタイルの平均・1ゲームあたりの時間を出す
 */
import { createGame, applyCommand, legalDirs, LEVEL_IDS } from '../public/js/game.js';
import { suggest } from '../public/js/hint.js';
import { createRandom } from '../public/js/random.js';

const games = Number(process.argv[2] ?? 6);
const depth = Number(process.argv[3] ?? 2);
const MAX_MOVES = 6000;

function play(level, seed, chooser) {
    const game = createGame({ seed, level });
    while (!game.over && game.moves < MAX_MOVES) {
        if (!applyCommand(game, { type: 'move', dir: chooser(game) }).ok) break;
    }
    return game;
}

for (const level of LEVEL_IDS) {
    for (const [name, make] of [
        ['ヒント', () => (game) => suggest(game, { depth }).dir],
        ['でたらめ', () => { const rand = createRandom(7); return (game) => { const dirs = legalDirs(game.board, game.size); return dirs[Math.floor(rand() * dirs.length)]; }; }]
    ]) {
        const started = Date.now();
        let won = 0;
        let tiles = 0;
        let moves = 0;
        for (let s = 1; s <= games; s++) {
            const game = play(level, s, make());
            if (game.won) won++;
            tiles += Math.max(...game.board);
            moves += game.moves;
        }
        console.log(`${level.padEnd(7)} ${name.padEnd(5)} 目標到達 ${won}/${games}  最大タイル平均 ${Math.round(tiles / games)}  平均手数 ${Math.round(moves / games)}  ${Math.round((Date.now() - started) / games)}ms/ゲーム`);
    }
}
