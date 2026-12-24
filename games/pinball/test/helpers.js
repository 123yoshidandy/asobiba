import { applyCommand, createGame, tick } from '../public/js/game.js';

/**
 * 決まった動きで遊ぶ簡単なボット（テストと scripts/physics-bench.mjs 用）
 * ・待っているときは、少し置いてスプリングを引ききって離す
 * ・動いているときは、ボールがフリッパーの近くに来たら、その側のフリッパーを押す
 * 返り値：game（終わるか、maxTicks で止まる）。log に操作が残る
 */
export function playBot(seed, { maxTicks = 120 * 60 * 6, table = 'classic' } = {}) {
    const game = createGame(seed, table);
    let readyTicks = 0;
    while (game.phase !== 'over' && game.tick < maxTicks) {
        const { ball } = game.world;
        if (game.phase === 'ready') {
            readyTicks++;
            if (readyTicks === 20) applyCommand(game, { type: 'plunger', down: true });
            if (readyTicks === 20 + 100) applyCommand(game, { type: 'plunger', down: false });
        } else {
            readyTicks = 0;
            const near = ball.y > 560 && ball.y < 700 && Math.hypot(ball.vx, ball.vy) > 60;
            applyCommand(game, { type: 'flipper', side: 'left', down: near && ball.x < 184 && ball.vy > -50 });
            applyCommand(game, { type: 'flipper', side: 'right', down: near && ball.x >= 184 && ball.vy > -50 });
        }
        tick(game);
    }
    return game;
}
